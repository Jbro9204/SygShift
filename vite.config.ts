import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cloudflare } from '@cloudflare/vite-plugin'

export default defineConfig({
  plugins: [react(), cloudflare()],
  build: {
    // Keep even the smallest signature font subsets compatible with font-src 'self'.
    assetsInlineLimit: file => /\.woff2?$/i.test(file) ? false : undefined,
  },
})
