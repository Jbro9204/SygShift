import { defineConfig, devices } from '@playwright/test'

const port = 4185 + Number(process.env.PLAYWRIGHT_PORT_OFFSET ?? 0)

// Run the actual help workflow without rebuilding the production bundle or
// starting the unrelated fixture servers that share the default Vite cache.
export default defineConfig({
  testDir: './e2e',
  testMatch: 'support-workflow.spec.ts',
  workers: 2,
  projects: [
    { name: 'desktop-chromium', use: devices['Desktop Chrome'] },
    { name: 'mobile-chromium', use: devices['Pixel 7'] },
  ],
  webServer: {
    command: 'pnpm exec vite --config tests/fixtures/support-vite.config.ts',
    cwd: process.cwd(),
    url: `http://127.0.0.1:${port}/tests/fixtures/support-ui.html`,
    reuseExistingServer: false,
  },
})
