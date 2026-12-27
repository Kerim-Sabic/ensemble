import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const shared = resolve('src/shared')

// The built page may only load its own files and local images. The dev server
// needs inline scripts for hot reload, so the policy is added to builds only.
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: media:; media-src 'self' media:; font-src 'self' data:; connect-src 'self'; frame-src ensemble-app: ensemble-site: media://doc http://localhost:* http://127.0.0.1:*; object-src 'none'; base-uri 'none'"
const csp = {
  name: 'ensemble-csp',
  apply: 'build' as const,
  transformIndexHtml: (html: string) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
}

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': shared } },
    build: {
      externalizeDeps: true,
      // code-worker is the thread that knows the project's files (src/main/code/map.ts; all of them are found by src/main/beside.ts).
      // docs-worker is the one that reads a folder's documents (src/main/docs/folder.ts).
      // stay-worker reads the sources of what is kept up to date (src/main/stay/aside.ts).
      // differ-worker finds what is different between two moments (src/main/differ/index.ts).
      // rehearse-worker plays a risky command on a copy while its question stands (src/main/safe/rehearse/index.ts).
      // find-worker does the search for everything on Ctrl+K (src/main/find/index.ts).
      // The other three programs: the app, the thread that does Cortex's slow work (first scan of the notes,
      // the embedding model, reading chat transcripts; src/main/vault.ts looks for it beside itself), and
      // the Cortex MCP server that Claude Code and Claude Desktop start with Ensemble's own binary as
      // Node (src/cortex/mcp-main.ts, out/main/cortex-mcp.js; src/main/cortex/connect.ts registers it).
      // Electron's own fs, without its .asar handling: electron-vite does not know the name.
      rollupOptions: { external: ['original-fs'], input: { index: resolve('src/main/index.ts'), 'cortex-worker': resolve('src/cortex/worker.ts'), 'code-worker': resolve('src/main/code/worker.ts'), 'docs-worker': resolve('src/main/docs/worker.ts'), 'find-worker': resolve('src/main/find/worker.ts'), 'undo-worker': resolve('src/main/undo/worker.ts'), 'why-worker': resolve('src/main/why/worker.ts'), 'joins-worker': resolve('src/main/joins/worker.ts'), 'rehearse-worker': resolve('src/main/safe/rehearse/worker.ts'), 'storage-worker': resolve('src/main/storage/map-worker.ts'), 'records-worker': resolve('src/main/storage/records-worker.ts'), 'stay-worker': resolve('src/main/stay/worker.ts'), 'differ-worker': resolve('src/main/differ/worker.ts'), 'cortex-mcp': resolve('src/cortex/mcp-main.ts') } },
    },
  },
  preload: {
    resolve: { alias: { '@shared': shared } },
    build: {
      externalizeDeps: true,
      rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } },
    },
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias: { '@': resolve('src/renderer/src'), '@shared': shared } },
    plugins: [react(), tailwindcss(), csp],
    build: {
      // Half as much to read at every start. Names of functions stay, so that a report of an error still says where it was.
      rollupOptions: { input: { index: resolve('src/renderer/index.html'), quick: resolve('src/renderer/quick.html') }, output: { minify: { compress: { keepNames: { function: true, class: true } }, mangle: { keepNames: true }, codegen: true } } },
    },
  },
})
