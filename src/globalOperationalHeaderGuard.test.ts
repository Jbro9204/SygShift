/// <reference types="node" />

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
const shell = readFileSync(join(root, 'src', 'components', 'AppShell.tsx'), 'utf8')
const header = readFileSync(join(root, 'src', 'components', 'OperationalTimeHeader.tsx'), 'utf8')
const time = readFileSync(join(root, 'src', 'lib', 'time.ts'), 'utf8')
const css = readFileSync(join(root, 'src', 'App.css'), 'utf8')
const themeCss = readFileSync(join(root, 'src', 'theme.css'), 'utf8')
const index = readFileSync(join(root, 'index.html'), 'utf8')
const themeBootstrap = readFileSync(join(root, 'public', 'theme-init.js'), 'utf8')

describe('global operational time header guardrails', () => {
  it('extends the single authenticated shell and preserves its account and alert systems', () => {
    expect(shell).toContain('<OperationalTimeHeader')
    expect(shell).toContain('serverTimestamp={maintenanceStatusQuery.data?.serverTime}')
    expect(shell).toContain('employeeTimeZone={sessionContext?.timeZone}')
    expect(shell).not.toContain('timeZone={personalDisplayTimeZone')
    expect(shell).toContain('WorkspaceAlertStrip entries={workspaceAlerts}')
    expect(shell).not.toContain('WORKSPACE_ALERT_ROTATE_MS')
    expect(shell).toContain('Show next alert')
    expect(shell).toContain('Open My Account for')
    expect(shell).toContain('aria-label="Sign Out"')
    expect(shell).toContain('aria-label="Use light mode"')
    expect(shell).toContain('aria-label="Use dark mode"')
    expect(shell.match(/<OperationalTimeHeader/g)).toHaveLength(1)
  })

  it('uses one cleaned-up timer, prioritizing the employee zone over the device', () => {
    expect(header.match(/window\.setInterval/g)).toHaveLength(1)
    expect(header).toContain('window.clearInterval(interval)')
    expect(header).toContain('browserSystemTimeZone')
    expect(header).toContain('hasEmployeeZone ? employeeTimeZone : deviceTimeZone')
    expect(header).not.toContain("timeZone ?? 'America/Denver'")
    expect(header).toContain("hasEmployeeZone ? 'Current employee time' : 'Current device time'")
    expect(header).toContain('<CalendarDays')
    expect(header).not.toContain('aria-live')
    expect(header).not.toContain('AnalogClock')
    expect(header).not.toContain('OPERATIONAL_TIME_ZONES')
    expect(header).not.toMatch(/\b(EST|EDT|CST|CDT|MST|MDT|PST|PDT)\b/)
  })

  it('initializes the saved or operating-system theme before React paints', () => {
    expect(index).toContain('<script src="/theme-init.js"></script>')
    expect(themeBootstrap).toContain("prefers-color-scheme: dark")
    expect(themeBootstrap).toContain("document.documentElement.dataset.theme = theme")
    expect(themeCss).toContain("html[data-theme='dark']")
    expect(themeCss).toContain('.user-profile-control')
    expect(themeCss).toContain('.theme-switcher__button')
  })

  it('caches formatters and keeps compact clock formatting separate from operational records', () => {
    expect(time).toContain('timeZoneClockFormatterCache')
    expect(time).toContain('hour24 === 0 || hour24 >= 13')
    expect(time).toContain('formatCompactDualTime')
    expect(time).toContain('formatDualTime(')
  })

  it('keeps one readable system-time display in the integrated top bar and places an inset alert below', () => {
    expect(header).toContain('className="user-system-time"')
    expect(header.indexOf('className="topbar"')).toBeLessThan(header.indexOf('user-system-time'))
    expect(header).toContain('className="user-system-time__time"')
    expect(header).toContain('{display.civilianTime} {display.abbreviation}')
    expect(header).not.toContain('className="user-system-time__zone"')
    expect(header).not.toContain('<em>System time</em>')
    expect(css).toContain('.user-system-time {')
    expect(css).toContain('.user-system-time__time {')
    expect(css).not.toContain('.user-system-time__zone {')
    expect(css).not.toContain('.user-system-time em')
    expect(css).not.toContain('.operational-clock')
    expect(themeCss).not.toContain('.operational-clock')
    expect(css).toContain('.workspace-alert-strip {')
    expect(css).toContain('margin: 14px clamp(24px, 4vw, 54px) 0')
    expect(css).toMatch(/\.topbar-date\s*\{[\s\S]*?font-size:\s*16px;/)
    expect(themeCss).toMatch(/\.topbar-date\s*\{[\s\S]*?font-size:\s*16px;/)
  })
})
