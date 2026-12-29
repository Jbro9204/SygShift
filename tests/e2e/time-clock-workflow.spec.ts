import { expect, test } from '@playwright/test'

const fixture = `http://127.0.0.1:${4186 + Number(process.env.PLAYWRIGHT_PORT_OFFSET ?? 0)}/tests/fixtures/clock-ui.html`
test('supervisor timecard: overnight date, elapsed time, mobile actions and cancel', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 820 })
  await page.goto(new URL('supervisor-timecard.html', fixture).href)
  const correct = page.getByRole('button', { name: 'Correct punch', exact: true }).last()
  await correct.click()
  const editor = page.getByRole('dialog', { name: 'Correct punch' })
  await expect(editor).toContainText('Workday 10/31/2026 · Punch 11/01/2026')
  await expect(editor.locator('input[type=date]')).toHaveValue('2026-11-01')
  const time = editor.locator('input[type=time]')
  await expect(time).toHaveValue('06:00')
  await time.fill('05:45')
  await expect(editor).toContainText('Estimated worked time: 8h 45m')
  for (const width of [320, 360, 390, 1440]) {
    await page.setViewportSize({ width, height: 820 })
    await expect.poll(() => editor.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    for (const name of ['Cancel', 'Save corrected punch']) {
      const button = editor.getByRole('button', { name, exact: true })
      await button.scrollIntoViewIfNeeded()
      await expect(button).toBeInViewport({ ratio: 0.99 })
    }
  }
  const cancel = editor.getByRole('button', { name: 'Cancel' })
  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('Discard unsaved punch changes?')
    await dialog.dismiss()
  })
  await cancel.click()
  await expect(time).toHaveValue('05:45')
  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('Discard unsaved punch changes?')
    await dialog.accept()
  })
  await cancel.click()
  await expect(editor).toHaveCount(0)
  await correct.click()
  await expect(time).toHaveValue('06:00')
})

test('manager missing pair: real elapsed time on a fall-back night and no save without confirmation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto(new URL('supervisor-timecard.html?missing-pair', fixture).href)
  await page.getByRole('button', { name: 'Add missing shift' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add missing shift' })
  const save = dialog.getByRole('button', { name: 'Save missing shift' })
  await dialog.getByLabel('Actual clock-in').fill('2026-10-31T22:00')
  await dialog.getByLabel('Actual clock-out').fill('2026-11-01T06:00')
  await dialog.getByLabel(/Verified reason/).fill('Verified synthetic work interval.')
  await expect(dialog).toContainText('Worked time: 9h 0m')
  await expect(save).toBeDisabled()
  await dialog.getByRole('checkbox').check()
  await expect(save).toBeEnabled()
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 700 })
    await expect.poll(() => dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    await save.scrollIntoViewIfNeeded()
    await expect(save).toBeInViewport({ ratio: 0.99 })
  }
  await dialog.getByLabel('Actual clock-out').fill('2026-11-01T05:45')
  await expect(dialog).toContainText('Worked time: 8h 45m')
  await expect(save).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toHaveCount(0)
})

for (const surface of ['home', 'workspace']) {
  for (const scenario of ['early', 'empty']) {
    test(`${surface}: ${scenario} clock-in opens real forced acknowledgment without a punch`, async ({ page }) => {
      await page.goto(`${fixture}?surface=${surface}&scenario=${scenario}`)
      await page.getByRole('button', { name: 'Clock in', exact: true }).click()
      const dialog = page.getByRole('alertdialog', { name: 'Your shift hasn’t started yet' })
      await expect(dialog).toBeVisible()
      await expect(dialog).toContainText('09/09/2026')
      await expect(dialog).toContainText('3:55 PM (15:55) EDT')
      await expect(dialog).toContainText('Acknowledging this notice will not clock you in.')
      await page.keyboard.press('Escape')
      await expect(dialog).toBeVisible()
      await expect(page.locator('#clock-fixture-records')).toHaveText('1 attempts · 0 punches')
      await dialog.getByRole('button', { name: 'Acknowledge & close' }).click()
      await expect(dialog).toHaveCount(0)
      await expect(page.getByText('Notice acknowledged')).toBeVisible()
      if (scenario === 'empty') {
        await expect(page.getByRole('link', { name: 'Report missing assignment' })).toBeVisible()
        await expect(page.getByRole('button', { name: 'Clock in', exact: true })).toBeDisabled()
        await expect(page.locator('#clock-fixture-records')).toHaveText('1 attempts · 0 punches')
        return
      }
      await page.getByRole('button', { name: 'Clock in', exact: true }).click()
      await expect(dialog).toBeVisible()
      await expect(page.locator('#clock-fixture-records')).toHaveText('2 attempts · 0 punches')
      const bounds = await dialog.boundingBox()
      expect(bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
      await expect(dialog.getByRole('button', { name: 'Acknowledge & close' })).toBeInViewport()
    })
  }
  for (const scenario of ['missing', 'ended', 'distant']) {
    test(`${surface}: McTester cannot accidentally clock in · ${scenario} shift`, async ({ page }) => {
      await page.goto(`${fixture}?surface=${surface}&scenario=${scenario}`)
      const link = page.getByRole('link', { name: 'Report missing assignment' })
      await expect(link).toHaveAttribute('href', 'https://sygilant.us/report-missing-shift')
      await expect(page.getByRole('link', { name: 'Request missing time' })).toHaveAttribute('href', '/time/my-time?request=missing-time')
      await expect(link).toBeVisible()
      const bounds = await link.boundingBox()
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
      await expect(page.getByRole('button', { name: 'Clock in', exact: true })).toBeDisabled()
      await expect(page.getByRole('button', { name: 'Resume work' })).toHaveCount(0)
      await expect(page.getByRole('combobox', { name: 'Shift for clock in' })).toHaveCount(0)
      if (scenario === 'distant') {
        await expect(page.getByText(/Clock-in opens 09\/09\/2026, 3:55 PM \(15:55\) EDT/)).toBeVisible()
        await expect(page.getByText(/Next: Test site · 09\/09\/2026, 4:00 PM/)).toBeVisible()
      }
      await expect(page.locator('#clock-fixture-records')).toHaveText('0 attempts · 0 punches')
    })
  }
  test(`${surface}: McTester must deliberately retry after a network disconnect`, async ({ page, context }) => {
    await page.goto(`${fixture}?surface=${surface}&scenario=ready`)
    const clockIn = page.getByRole('button', { name: 'Clock in', exact: true })
    await expect(clockIn).toBeEnabled()
    await context.setOffline(true)
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false)
    await clockIn.click()
    await expect(page.getByText(/You are offline. No punch was sent/)).toBeVisible()
    await expect(page.locator('#clock-fixture-records')).toHaveText('0 attempts · 0 punches')
    await context.setOffline(false)
    await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true)
    await expect(clockIn).toBeEnabled()
    await expect(page.locator('#clock-fixture-records')).toHaveText('0 attempts · 0 punches')
    await clockIn.click()
    await expect(page.locator('#clock-fixture-records')).toHaveText('1 attempts · 1 punches')
  })
  test(`${surface}: McTester gets the active assignment instead of the last ended segment`, async ({ page }) => {
    await page.goto(`${fixture}?surface=${surface}&scenario=prior-current`)
    await page.getByRole('button', { name: 'Clock in', exact: true }).click()
    await expect(page.locator('#clock-fixture-records')).toHaveAttribute('data-shift', '20000000-0000-4000-8000-000000000002')
    await expect(page.locator('#clock-fixture-records')).toHaveText('1 attempts · 1 punches')
    await expect(page.getByRole('button', { name: 'Clock out', exact: true })).toBeEnabled()
  })
  test(`${surface}: real clock-in, break, clock-out and same-shift return remain usable`, async ({ page }) => {
    await page.goto(`${fixture}?surface=${surface}&scenario=ready`)
    for (const label of ['Clock in', 'Start break', 'End break', 'Clock out']) {
      const action = page.getByRole('button', { name: label, exact: true })
      if (label === 'Start break') {
        await expect(page.locator('.clock-break-policy')).toBeVisible()
        await expect(action).toHaveAccessibleDescription(/unpaid time only.*authorized paid break, stay clocked in/)
      } else if (label === 'End break') {
        await expect(action).toHaveAccessibleDescription(/This break is unpaid.*My Time.*Request correction/)
      }
      await action.click()
    }
    await expect(page.locator('.clock-break-policy')).toHaveCount(0)
    await expect(page.locator('#clock-fixture-records')).toHaveText('4 attempts · 4 punches')
    await expect(page.getByRole('button', { name: 'Resume work', exact: true })).toBeEnabled()
    const resume = page.getByRole('button', { name: 'Resume work', exact: true })
    page.once('dialog', dialog => dialog.dismiss())
    await resume.click()
    await expect(resume).toBeEnabled()
    page.once('dialog', async dialog => {
      expect(dialog.message()).toContain('same shift')
      await dialog.accept()
    })
    await resume.click()
    await expect(page.locator('#clock-fixture-records')).toHaveText('5 attempts · 5 punches')
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
  })

  test(`${surface}: an ended shift remains resumable only as the employee's prior segment`, async ({ page }) => {
    await page.goto(`${fixture}?surface=${surface}&scenario=resume-after-end`)
    await expect(page.getByRole('button', { name: 'Resume work', exact: true })).toBeEnabled()
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: 'Resume work', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Clock out', exact: true })).toBeEnabled()
    await expect(page.locator('#clock-fixture-records')).toHaveText('1 attempts · 1 punches')
  })
  test(`${surface}: dashboard failure is visible and recoverable, not a false off-clock punch`, async ({ page }) => {
    await page.goto(`${fixture}?surface=${surface}&scenario=error`)
    await expect(page.getByRole('button', { name: 'Clock in', exact: true })).toBeDisabled()
    await page.getByRole('button', { name: 'Retry clock status' }).click()
    await expect(page.getByRole('button', { name: 'Clock in', exact: true })).toBeEnabled()
    await expect(page.locator('#clock-fixture-records')).toHaveText('0 attempts · 0 punches')
  })
  test(`${surface}: no assignment shows accurate guidance without inventing an early shift`, async ({ page }) => {
    await page.goto(`${fixture}?surface=${surface}&scenario=no-assignment`)
    await page.getByRole('button', { name: 'Clock in', exact: true }).click()
    await expect(page.getByText('No active published shift is assigned for clock-in.', { exact: false })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Clock in', exact: true })).toBeDisabled()
    await expect(page.getByRole('link', { name: 'Report missing assignment' })).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: 'No active published shift is assigned for clock-in.' })).toBeVisible()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    await expect(page.locator('#clock-fixture-records')).toHaveText('1 attempts · 0 punches')
  })
}
for (const role of ['guard', 'admin', 'dispatcher', 'supervisor']) {
  test(`Home preserves active clock-out and break controls for ${role}, even without shift metadata`, async ({ page }) => {
    await page.goto(`${fixture}?scenario=working&role=${role}`)
    await expect(page.getByRole('button', { name: 'Clock out', exact: true })).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Start break', exact: true })).toBeEnabled()
    await page.getByRole('link', { name: 'My Time', exact: true }).first().click()
    await expect(page.getByRole('button', { name: 'Clock out', exact: true })).toBeEnabled()
  })
}
test('Home offers selection instead of silently punching an ambiguous shift', async ({ page }) => {
  await page.goto(`${fixture}?scenario=multiple`)
  await page.getByRole('link', { name: 'Choose shift' }).click()
  await expect(page.getByRole('combobox', { name: 'Shift for clock in' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Clock in', exact: true })).toBeDisabled()
  await expect(page.locator('#clock-fixture-records')).toHaveText('0 attempts · 0 punches')
  await page.getByRole('combobox', { name: 'Shift for clock in' }).selectOption('20000000-0000-4000-8000-000000000002')
  await page.getByRole('button', { name: 'Clock in', exact: true }).click()
  await expect(page.locator('#clock-fixture-records')).toHaveAttribute('data-shift', '20000000-0000-4000-8000-000000000002')
  await expect(page.locator('#clock-fixture-records')).toHaveText('1 attempts · 1 punches')
})
test('Read-only time access does not gain punch permission', async ({ page }) => {
  await page.goto(`${fixture}?scenario=working&viewonly`)
  await expect(page.getByRole('region', { name: 'Current time status' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Clock out', exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: 'My Time', exact: true }).first().click()
  await expect(page.getByRole('button', { name: 'Clock out', exact: true })).toBeDisabled()
})

for (const theme of ['light', 'dark']) {
  test(`Early warning remains readable in ${theme} mode`, async ({ page }, testInfo) => {
    await page.goto(`${fixture}?theme=${theme}`)
    await page.getByRole('button', { name: 'Clock in', exact: true }).click()
    const dialog = page.getByRole('alertdialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Acknowledge & close' })).toBeInViewport()
    await page.screenshot({ path: testInfo.outputPath(`early-warning-${theme}.png`) })
  })
}

test('Home prevents rapid duplicate submissions and keeps My Time in sync', async ({ page }) => {
  await page.goto(`${fixture}?scenario=ready`)
  await page.getByRole('button', { name: 'Clock in', exact: true }).dblclick()
  await expect(page.getByRole('button', { name: 'Clock out', exact: true })).toBeEnabled()
  await page.getByRole('link', { name: 'My Time', exact: true }).first().click()
  await expect(page.getByRole('button', { name: 'Clock out', exact: true })).toBeEnabled()
  await expect(page.locator('#clock-fixture-records')).toHaveText('1 attempts · 1 punches')
})

test.describe('Employee calendar on a traveling device', () => {
  test.use({ timezoneId: 'Asia/Kathmandu' })

  test('McTester sees the exact pay period and next-day confirmation across a year boundary', async ({ page }) => {
    await page.goto(new URL('personal-hours.html', fixture).href)
    await expect(page.locator('.my-time-summary-card')).toContainText('12/13/2026 - 12/26/2026')
    await page.getByRole('button', { name: 'Request missing time' }).click()
    const dialog = page.getByRole('dialog', { name: 'Request missing time' })
    await dialog.getByLabel('Work date').fill('2025-12-31')
    await dialog.getByLabel('Clock-in time').fill('21:00')
    await dialog.getByLabel('Clock-out time').fill('06:00')
    await expect(dialog.getByLabel(/Confirm overnight work: clock-out is on 01\/01\/2026 at 06:00/)).not.toBeChecked()
    await expect(dialog.getByText(/540 elapsed min/)).toBeVisible()
  })
})

for (const height of [568, 700]) {
  test('populated personal hours: dates, actions, periods and all seven punch days fit a narrow phone at height ' + height, async ({ page }) => {
    await page.setViewportSize({ width: 320, height })
    await page.goto(new URL('personal-hours.html', fixture).href)
    const rows = page.locator('.my-time-row')
    const tabs = page.locator('.recent-punch-day-tab')
    const period = page.getByLabel('Pay period', { exact: true })
    const metric = (label: string) => page.locator('.my-time-summary-card .time-metric')
      .filter({ has: page.getByText(label, { exact: true }) }).locator('strong')
    await expect(metric('Flagged shifts')).toHaveText('0')
    await expect(metric('Pending punch corrections')).toHaveText('1')
    await expect(metric('Pending missing-time requests')).toHaveText('1')
    await expect(rows).toHaveCount(7)
    await expect(tabs).toHaveCount(7)
    for (const width of [320, 360, 390, 412]) {
      await page.setViewportSize({ width, height })
      await expect.poll(() => page.locator('body, .my-time-period-picker, .my-time-summary-card .time-metric, .my-time-row, .recent-punch-day-tabs, .time-event-list--day').evaluateAll(
        nodes => nodes.every(node => node.scrollWidth <= node.clientWidth + 1),
      )).toBe(true)
      await expect.poll(() => rows.first().locator('.my-time-row__date').evaluate(el => el.clientWidth)).toBeGreaterThanOrEqual(96)
      const action = rows.first().getByRole('button', { name: 'Request correction' })
      await expect(action).toBeVisible()
      expect(await action.evaluate(el => el.clientHeight >= 42 && el.clientWidth >= 120 && el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    }
    await page.setViewportSize({ width: 320, height })
    for (let i = 0; i < 7; i++) {
      await tabs.nth(i).click()
      await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true')
      await expect(page.locator('.time-event-list--day .time-event')).toHaveCount(4)
    }
    // Exercise a larger system font, not just the desktop runner's default metrics.
    await page.addStyleTag({ content: '.my-time-period-picker select { font-size: 20px !important; }' })
    for (const offset of ['1', '2', '0']) {
      await period.selectOption(offset)
      await expect(period).toHaveValue(offset)
      await expect(metric('Pending punch corrections')).toHaveText(offset === '0' ? '1' : '0')
      await expect(metric('Pending missing-time requests')).toHaveText(offset === '0' ? '1' : '0')
      await expect(page.getByText('Missing worked time', { exact: true })).toBeVisible()
      await expect(metric('Flagged shifts')).toHaveText(offset === '1' ? '1' : '0')
      await expect(page.getByText('Multiple work segments', { exact: true })).toHaveCount(offset === '1' ? 1 : 0)
      await expect(page.getByText(/multiple_work_segments/)).toHaveCount(0)
      const otherPeriods = page.getByRole('region', { name: 'Pending missing time in other pay periods' })
      await expect(otherPeriods).toHaveCount(offset === '0' ? 0 : 1)
      if (offset !== '0') {
        await expect(otherPeriods.getByText('Missing worked time', { exact: true })).toBeVisible()
        await expect(page.getByText('No pending correction requests for this period')).toBeVisible()
      }
      await expect.poll(() => page.locator('body, .my-time-row, .my-time-correction-card').evaluateAll(
        nodes => nodes.every(node => node.scrollWidth <= node.clientWidth + 1),
      )).toBe(true)
      await expect(page.locator('.my-time-summary-card')).toContainText(['12/13/2026 - 12/26/2026', '11/29/2026 - 12/12/2026', '11/15/2026 - 11/28/2026'][Number(offset)])
      await expect.poll(() => period.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    }
    await page.getByRole('button', { name: 'Request missing time' }).click()
    const dialog = page.locator('dialog[open]')
    await expect(dialog).toBeVisible()
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  })
}
