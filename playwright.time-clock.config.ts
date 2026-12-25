import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: ['time-clock-workflow.spec.ts', 'guard-mobile.spec.ts'],
  // The release runner owns the one required fixture. Keep this release gate
  // independent from the generic suite's seven-server webServer configuration.
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  // Include the failing synthetic browser assertion in the hosted check, not just the process exit code.
  reporter: process.env.GITHUB_ACTIONS === 'true' ? [['list'], ['github']] : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
  ],
})
