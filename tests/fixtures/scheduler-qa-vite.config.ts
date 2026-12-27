import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  envDir: false, cacheDir: '.work/scheduler-qa',
  plugins: [react(), {
    name: 'scheduler-fixture-only',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (['/scheduler', '/schedule'].includes(req.url?.split('?')[0] ?? '')) req.url = '/tests/fixtures/scheduler-qa.html'
        next()
      })
    },
  }],
  resolve: { alias: [{ find: /.*\/lib\/supabase$/, replacement: fileURLToPath(new URL('./scheduler-qa-data.ts', import.meta.url)) }] },
  server: { host: '127.0.0.1', port: 4298, strictPort: true },
})
