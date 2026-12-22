import path from 'node:path'
import { defineConfig } from 'vitest/config'

// The Cortex engine's own tests (src/cortex/test) and the graph view's (src/renderer/src/components/cortex/graph/test). The app's checks run through `pnpm auto-test`.
export default defineConfig({
  resolve: { alias: { '@shared': path.resolve('src/shared'), '@': path.resolve('src/renderer/src') } },
  test: { include: ['src/cortex/test/**/*.test.ts', 'src/cortex/import/test/**/*.test.ts', 'src/renderer/src/components/cortex/graph/test/**/*.test.ts', 'src/renderer/src/components/cortex/test/**/*.test.ts'], testTimeout: 30000 },
})
