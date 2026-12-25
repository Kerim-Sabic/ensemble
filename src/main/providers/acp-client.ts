// What every agent that speaks the Agent Client Protocol (ACP) over its own standard input and output has in common:
// the connection, its settings, and the tool servers it is given. Gemini (gemini-acp.ts) and Grok (grok-acp.ts) use it.
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { Readable, Writable } from 'node:stream'
import type {
  ClientApp, ClientConnection, ClientContext, McpServer, SessionConfigOption, SessionConfigSelectOption,
} from '@agentclientprotocol/sdk'
import { acpSdk } from '../lazy'
import type { RuntimeOptions } from './types'

/** Speaks to a program that has just been started. `stopped` is said when it ends by itself. */
export function speakAcp(child: ChildProcessWithoutNullStreams, app: ClientApp, stopped: string): ClientConnection {
  const stream = acpSdk().ndJsonStream(
    Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
    Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
    { maxMessageBytes: 32 * 1024 * 1024 },
  )
  const connection = app.connect(stream)
  // Provider logs can contain authorization URLs and private project data.
  child.stderr.resume()
  const stop = (): void => connection.close(new Error(stopped))
  child.once('error', stop)
  child.stdin.on('error', stop)
  child.once('close', stop)
  connection.signal.addEventListener('abort', () => {
    child.stdin.end()
    // A normal EOF lets the CLI clean up its own servers. Bound a hung shutdown.
    const kill = setTimeout(() => { if (child.exitCode === null && !child.killed) child.kill() }, 1500)
    kill.unref()
    child.once('close', () => clearTimeout(kill))
  }, { once: true })
  return connection
}

type Select = Extract<SessionConfigOption, { type: 'select' }>
export function setting(config: SessionConfigOption[], id: string): Select | undefined {
  return config.find((c): c is Select => c.type === 'select' && c.id === id)
}

export function values(s?: Select): SessionConfigSelectOption[] {
  return s?.options.flatMap(item => 'options' in item ? item.options : [item]) || []
}

/** Chooses one of the offered values and makes sure that it took. */
export async function selectSetting(agent: ClientContext, sessionId: string, config: SessionConfigOption[], id: string, value: string,
  say: { missing: string; refused: string }): Promise<SessionConfigOption[]> {
  const option = setting(config, id)
  if (option?.currentValue === value) return config
  if (!values(option).some(e => e.value === value)) throw new Error(say.missing)
  const { configOptions } = await agent.request('session/set_config_option', { sessionId, configId: id, value })
  if (setting(configOptions, id)?.currentValue !== value) throw new Error(say.refused)
  return configOptions
}

/** The agent wants a sign-in first. */
export function authError(e: unknown): boolean {
  return e instanceof acpSdk().RequestError && e.code === -32000
}

const pairs = (obj: unknown): { name: string; value: string }[] =>
  Object.entries(obj || {}).map(([name, value]) => ({ name, value: String(value) }))

/** Only connectors granted to this account, passed per session over stdio.
 * The local team endpoint is reserved and always belongs to the hub.
 * A server reached over HTTP or SSE is offered only to a CLI that said it can use one. */
export function acpServers(o: Pick<RuntimeOptions, 'toolsUrl' | 'geminiRelay' | 'connectors' | 'guard' | 'jsonOnly'>, can: { http?: boolean; sse?: boolean } = { http: true }): McpServer[] {
  if (o.guard || o.jsonOnly) return []
  const servers: McpServer[] = []
  if (o.toolsUrl && can.http) servers.push({ name: 'team', type: 'http', url: o.toolsUrl, headers: [] })
  else if (o.toolsUrl && o.geminiRelay) {
    // ACP requires stdio even when HTTP isn't advertised. Keep the agent's
    // private route out of the command line and out of other connectors.
    servers.push({ name: 'team', command: process.execPath, args: [o.geminiRelay],
      env: pairs({ ELECTRON_RUN_AS_NODE: '1', ENSEMBLE_TEAM_URL: o.toolsUrl }) })
  }
  for (const [name, c] of Object.entries(o.connectors || {})) {
    if (name === 'team') continue
    if (c.type === 'stdio' && typeof c.command === 'string') {
      servers.push({ name, command: c.command, args: Array.isArray(c.args) ? c.args.map(String) : [], env: pairs(c.env) })
    } else if (typeof c.url === 'string' && ((c.type === 'http' && can.http) || (c.type === 'sse' && can.sse))) {
      servers.push({ name, type: c.type, url: c.url, headers: pairs(c.headers) })
    }
  }
  return servers
}
