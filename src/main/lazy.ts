// Large libraries that most starts do not need at once. Each is read when it is first used, not before the window can
// open. Node reads an ES module with `require` in one go, so whoever uses one need not wait for a promise; it is the
// same module, with the same classes, that an `import` of it gives.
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

// The MCP library has a second copy for `require`, whose classes are not those of the first, so its parts are imported,
// and whoever uses one waits. The name reaches `import` as a value: written out there, it would make every script that
// bundles this code into a single file want to split it.
type Mcp = typeof import('@modelcontextprotocol/sdk/client/index.js') & typeof import('@modelcontextprotocol/sdk/client/stdio.js')
  & typeof import('@modelcontextprotocol/sdk/client/streamableHttp.js') & typeof import('@modelcontextprotocol/sdk/client/sse.js')
const part = <T>(name: string): Promise<T> => {
  const file = `@modelcontextprotocol/sdk/${name}.js`
  return import(/* @vite-ignore */ file) as Promise<T>
}

/** What it takes to reach a connector. */
export const mcpClient = async (): Promise<Mcp> => Object.assign({}, ...await Promise.all(['index', 'stdio', 'streamableHttp', 'sse'].map((n) => part<object>(`client/${n}`)))) as Mcp
export const mcpAuth = () => part<typeof import('@modelcontextprotocol/sdk/client/auth.js')>('client/auth')
export const mcpServer = () => part<typeof import('@modelcontextprotocol/sdk/server/mcp.js')>('server/mcp')
export const mcpHttp = () => part<typeof import('@modelcontextprotocol/sdk/server/streamableHttp.js')>('server/streamableHttp')
