// Large libraries that most starts do not need at once. Each is read when it is first used, not before the window can
// open. Node reads an ES module with `require` in one go, so whoever uses one need not wait for a promise; it is the
// same module, with the same classes, that an `import` of it gives. (The MCP library has a second copy for `require`:
// where it is used it is imported with `await import()` instead.)
import { createRequire } from 'node:module'

const load = createRequire(import.meta.url)

/** Nothing happens until it is asked for, and then only once. */
function library<T>(name: string): () => T {
  let it: T | undefined
  return () => (it ??= load(name) as T)
}

export const claudeSdk = library<typeof import('@anthropic-ai/claude-agent-sdk')>('@anthropic-ai/claude-agent-sdk')
export const acpSdk = library<typeof import('@agentclientprotocol/sdk')>('@agentclientprotocol/sdk')
export const updaterSdk = library<typeof import('electron-updater')>('electron-updater')
