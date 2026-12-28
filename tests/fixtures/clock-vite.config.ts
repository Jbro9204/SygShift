import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [react()], envDir: false,
  // Both the data layer (../lib/supabase) and helpers inside lib (./supabase)
  // must use the synthetic transport, even when bundled for the release run.
  resolve: { alias: [{ find: /^(?:.*\/lib|\.)\/supabase$/, replacement: fileURLToPath(new URL('./clock-data.ts', import.meta.url)) }] },
  // Vite discards null inline overrides when merging server configuration.
  // Keep this fixed test graph independent of Playwright trace/file activity.
  server: { host: '127.0.0.1', port: 4186 + Number(process.env.PLAYWRIGHT_PORT_OFFSET ?? 0), strictPort: true, watch: null },
})
