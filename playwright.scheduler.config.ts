import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir:'./tests/scheduler', workers: 2, retries:0,
  projects:[{name:'desktop',use:devices['Desktop Chrome']},{name:'mobile',use:devices['Pixel 7']}],
  use:{baseURL:'http://127.0.0.1:4298',channel:process.env.PLAYWRIGHT_CHANNEL ?? undefined,actionTimeout:5000},
  webServer:{
    command:'pnpm exec vite --config tests/fixtures/scheduler-qa-vite.config.ts',
    url:'http://127.0.0.1:4298/tests/fixtures/scheduler-qa.html',
    reuseExistingServer:false,
  },
})
