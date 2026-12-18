import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const root = import.meta.dirname
const renderer = resolve(root, '../src/renderer')

export default defineConfig(({ mode, command }) => ({
  root: mode === 'resource' ? resolve(root, 'resource') : root,
  base: './',
  define: { __WEB_RESOURCE__: JSON.stringify(mode === 'resource') },
  resolve: {
    alias: { '@': renderer, '@shared': resolve(root, '../src/shared') },
    dedupe: [
      '@azure/msal-browser', 'dynamics-web-api', 'lucide-react', 'react', 'react-dom',
      'react-json-tree', 'react-router', 'tailwindcss', 'zustand'
    ]
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'browser-security',
      transformIndexHtml(html) {
        if (mode === 'resource' || command !== 'build') return html
        const csp = [
          "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data:", "font-src 'self' data:",
          "connect-src 'self' https://login.microsoftonline.com https://*.dynamics.com",
          "frame-src 'self' https://login.microsoftonline.com", "object-src 'none'", "base-uri 'none'", "form-action 'none'"
        ].join('; ')
        return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}">`)
      },
      generateBundle(_options, bundle) {
        for (const output of Object.values(bundle)) {
          if (output.type !== 'chunk') continue
          for (const id of Object.keys(output.modules)) {
            if (/[/\\]src[/\\]main[/\\]|[/\\]node_modules[/\\](?:electron|@azure[/\\]msal-node)[/\\]/.test(id)) {
              this.error(`Desktop-only module included in browser output: ${id}`)
            }
            if (!id.replaceAll('\\', '/').includes('/node_modules/') && /\.(?:ts|tsx|js|jsx)$/.test(id)) {
              const code = this.getModuleInfo(id)?.code ?? ''
              if (/client[_ -]?secret|clientCredentials|ConfidentialClientApplication/i.test(code)) {
                this.error(`Confidential-client handling included in application module: ${id}`)
              }
            }
          }
        }
      }
    }
  ],
  server: { fs: { allow: [resolve(root, '..')] } },
  build: {
    outDir: resolve(root, mode === 'resource' ? 'dist/resource' : 'dist/standalone'),
    emptyOutDir: true,
    // The single-bundle web resource is expected to exceed the default 500 kB warning.
    chunkSizeWarningLimit: mode === 'resource' ? 1024 : undefined,
    rolldownOptions: {
      input: mode === 'resource'
        ? [resolve(root, 'resource/index.html')]
        : [resolve(root, 'index.html'), resolve(root, 'redirect.html')],
      // The web resource ships as one self-contained HTML file (scripts/single-file.mjs), so it has no lazy chunks.
      output: mode === 'resource' ? { codeSplitting: false } : undefined
    }
  }
}))
