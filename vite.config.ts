import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cloudflare } from '@cloudflare/vite-plugin'
import { retiredHrPageInBundle } from './src/app/retiredHrBuild.ts'

export default defineConfig({
  plugins: [react(), cloudflare(), {
    name: 'exclude-retired-hr-pages',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue
        const retired = retiredHrPageInBundle(Object.keys(output.modules))
        if (retired) this.error(`Retired HR page in ${output.fileName}: ${retired}. Use the Sygilant handoff.`)
      }
    },
  }],
  build: {
    // Keep even the smallest signature font subsets compatible with font-src 'self'.
    assetsInlineLimit: file => /\.woff2?$/i.test(file) ? false : undefined,
  },
})
