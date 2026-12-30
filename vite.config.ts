import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { cloudflare } from '@cloudflare/vite-plugin'
import { retiredHrPageInBundle } from './src/app/retiredHrBuild.ts'

export default defineConfig({
  plugins: [react(), cloudflare(), {
    name: 'stamp-client-build',
    apply: 'build',
    transformIndexHtml() {
      // Pin the page that was loaded, not the Worker handling a later status request.
      const source = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim()
      if (!/^[0-9a-f]{40}$/.test(source)) throw new Error('Could not identify the SygShift source revision.')
      return [{ tag: 'meta', attrs: { name: 'sygshift-build', content: source.slice(0, 12) } }]
    },
  }, {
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
