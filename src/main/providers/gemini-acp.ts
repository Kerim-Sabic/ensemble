import { spawn } from 'node:child_process'
import { Readable, Writable } from 'node:stream'
import type {
  ClientApp, ClientConnection, ClientContext, InitializeResponse,
  SessionConfigOption, SessionConfigSelectOption,
} from '@agentclientprotocol/sdk'
import type { ModelOption } from '@shared/types'
import { acpSdk } from '../lazy'
import { geminiEnv, googleAccount, googleLogin } from './gemini-cli'

/** One Google CLI per connection. The session, never the renderer, owns its stdio. */
export function connectGemini(exe: string, cwd: string, app: ClientApp): ClientConnection {
  const child = spawn(exe, ['acp', '--disable-telemetry'], { cwd, env: geminiEnv(), windowsHide: true })
  const stream = acpSdk().ndJsonStream(
    Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
    Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
    { maxMessageBytes: 32 * 1024 * 1024 },
  )
  const connection = app.connect(stream)
  // Provider logs can contain authorization URLs and private project data.
  child.stderr.resume()
  const stop = (): void => connection.close(new Error('Antigravity CLI stopped. Check your installation and try again.'))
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

// What each installed CLI said when it last introduced itself: can it reach a tool
// server over HTTP, which is how Ensemble's team tools are served? Not known until
// that CLI has answered once (an account check is enough).
const teamTools = new Map<string, boolean>()

/** false: this CLI said it cannot use Ensemble's team tools. undefined: it has not said yet. */
export const geminiTeamTools = (exe: string | null | undefined): boolean | undefined => (exe ? teamTools.get(exe) : undefined)

export async function initializeGemini(agent: ClientContext, exe?: string): Promise<InitializeResponse> {
  const hello = await agent.request('initialize', {
    protocolVersion: acpSdk().PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: 'Ensemble', version: '1' },
  })
  if (hello.protocolVersion !== acpSdk().PROTOCOL_VERSION || !hello.authMethods?.some(m => m.id === 'oauth-personal')) {
    throw new Error('Update Google Antigravity CLI to a version that supports Google sign-in and try again.')
  }
  if (exe) teamTools.set(exe, !!hello.agentCapabilities?.mcpCapabilities?.http)
  return hello
}

type Select = Extract<SessionConfigOption, { type: 'select' }>
export function setting(config: SessionConfigOption[], id: string): Select | undefined {
  return config.find((c): c is Select => c.type === 'select' && c.id === id)
}

export function values(s?: Select): SessionConfigSelectOption[] {
  return s?.options.flatMap(item => 'options' in item ? item.options : [item]) || []
}

// Antigravity can offer non-Google models too. Keep this account on Gemini even
// if the CLI's most recent selection was a different provider.
export function geminiModels(config: SessionConfigOption[]): ModelOption[] {
  const model = setting(config, 'model')
  const choices = values(model).filter(m => m.value && /gemini/i.test(m.name + ' ' + m.value))
  if (!choices.length) throw new Error('Antigravity CLI did not offer a Gemini model. Check the signed-in Google account and its access to Antigravity.')
  const active = choices.find(m => m.value === model?.currentValue) || choices[0]
  const thinking = setting(config, 'thought_level')
  return choices.map(m => ({
    value: m.value, label: m.name, description: m.description || undefined, isDefault: m === active,
    // This option is scoped to the active model. Never guess another model's levels.
    efforts: m.value === model?.currentValue ? values(thinking).map(e => e.value) : [],
    defaultEffort: m.value === model?.currentValue ? thinking?.currentValue : undefined,
  }))
}

export async function selectGemini(agent: ClientContext, sessionId: string, config: SessionConfigOption[], id: string, value: string): Promise<SessionConfigOption[]> {
  const option = setting(config, id)
  if (option?.currentValue === value) return config
  if (!values(option).some(e => e.value === value)) throw new Error('That Gemini setting is unavailable. Refresh the account and choose again.')
  const { configOptions } = await agent.request('session/set_config_option', { sessionId, configId: id, value })
  if (setting(configOptions, id)?.currentValue !== value) throw new Error('Google did not apply the selected Gemini setting. Refresh the account and try again.')
  return configOptions
}

export function geminiAuthError(e: unknown): boolean {
  return e instanceof acpSdk().RequestError && e.code === -32000
}

/** Probe with an empty workspace, no MCP servers and no prompt. Only a deliberate
 * sign-in action may invoke the Google-owned browser flow.
 *
 * A sign-in is first asked for over the protocol. Google documents the method's name
 * but not that it opens a browser from here, so when it fails, or leaves no usable
 * session, the documented command (`agy login`) is run instead and the result is
 * taken from `login --status`. Cancelling ends whichever of the two is under way. */
export async function probeGemini(
  exe: string, cwd: string, signal: AbortSignal, onBrowser?: () => void, model?: string | null,
  connect = connectGemini, status = googleAccount, login = googleLogin,
): Promise<ModelOption[] | null> {
  const signedIn = await status(exe, cwd, 'status', signal)
  if (!signedIn && !onBrowser) return null
  signal.throwIfAborted()
  /** One CLI process. 'command': signing in over the protocol gave no session. */
  const look = async (trySession: boolean, mayAsk: boolean): Promise<ModelOption[] | null | 'command'> => {
    const conn = connect(exe, cwd, new (acpSdk().ClientApp)())
    const abort = (): void => conn.close(new Error('Google sign-in was cancelled or timed out. Try again.'))
    signal.addEventListener('abort', abort, { once: true })
    try {
      const { agent } = conn
      const hello = await initializeGemini(agent, exe)
      const begin = () => agent.request('session/new', { cwd, mcpServers: [] })
      let session: Awaited<ReturnType<typeof begin>> | undefined
      if (trySession) {
        try {
          session = await begin()
        } catch (err) {
          if (!geminiAuthError(err)) throw err
        }
      }
      if (!session) {
        if (!mayAsk || !onBrowser) return null
        onBrowser()
        try {
          await agent.request('authenticate', { methodId: 'oauth-personal' })
        } catch (err) {
          // Cancelled or timed out is an answer. Anything else: this CLI does not sign in this way.
          if (signal.aborted) throw err
          return 'command'
        }
        try {
          session = await begin()
        } catch (err) {
          if (signal.aborted || !geminiAuthError(err)) throw err
          return 'command'
        }
      }
      const config = session.configOptions || []
      const offered = geminiModels(config)
      const chosen = offered.find(m => m.value === model) || offered.find(m => m.isDefault)!
      if (setting(config, 'model')?.currentValue !== chosen.value) {
        const changed = await selectGemini(agent, session.sessionId, config, 'model', chosen.value)
        const active = geminiModels(changed).find(m => m.value === chosen.value)
        if (active) {
          chosen.efforts = active.efforts
          chosen.defaultEffort = active.defaultEffort
        }
      }
      if (hello.agentCapabilities?.sessionCapabilities?.close) {
        await agent.request('session/close', { sessionId: session.sessionId }).catch(() => {})
      }
      return offered
    } finally {
      signal.removeEventListener('abort', abort)
      conn.close()
    }
  }
  const first = await look(signedIn, true)
  if (first !== 'command') return first
  signal.throwIfAborted()
  await login(exe, cwd, signal)
  signal.throwIfAborted()
  if (!await status(exe, cwd, 'status', signal)) return null
  signal.throwIfAborted()
  // A CLI started before the sign-in may not see it: ask a fresh one, and never for a second browser.
  const second = await look(true, false)
  return second === 'command' ? null : second
}

/** What came of asking Google's CLI for the allowance. 'not-offered': this version has no "/usage" over this connection. */
export type GeminiAnswer = { state: 'answered'; text: string } | { state: 'not-offered' | 'signed-out' }

/** The allowance, in Google's own words: its documented "/usage" command, over the connection apps are meant to use, in an
 * empty session of its own. It uses no model turn. It is sent only when the CLI itself lists the command, because anything
 * it does not know would be taken for a message to the model. Asked when somebody looks at the account, never on a timer. */
export async function askGeminiUsage(exe: string, cwd: string, signal: AbortSignal, connect = connectGemini, wait = 5000): Promise<GeminiAnswer> {
  let text = ''
  let asked = false
  let astray = (): void => {}
  let listed: (has: boolean) => void = () => {}
  const offered = new Promise<boolean>((resolve) => { listed = resolve })
  const app = new (acpSdk().ClientApp)()
    .onNotification('session/update', ({ params: { update: u } }) => {
      if (u.sessionUpdate === 'available_commands_update') listed(u.availableCommands.some((c) => c.name.replace(/^\//, '').toLowerCase() === 'usage'))
      else if (!asked) return
      else if (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text' && text.length < 20_000) text += u.content.text
      // Thinking or a tool means that the model got it after all: stop it at once.
      else if (u.sessionUpdate === 'agent_thought_chunk' || u.sessionUpdate === 'tool_call') astray()
    })
    .onRequest('session/request_permission', () => ({ outcome: { outcome: 'cancelled' as const } }))
  const conn = connect(exe, cwd, app)
  const abort = (): void => conn.close(new Error('Google did not answer in time.'))
  signal.addEventListener('abort', abort, { once: true })
  let timer: NodeJS.Timeout | undefined
  try {
    signal.throwIfAborted()
    const { agent } = conn
    const hello = await initializeGemini(agent, exe)
    let sessionId: string
    try {
      ({ sessionId } = await agent.request('session/new', { cwd, mcpServers: [] }))
    } catch (e) {
      if (geminiAuthError(e)) return { state: 'signed-out' }
      throw e
    }
    timer = setTimeout(() => listed(false), wait)
    if (!await offered) return { state: 'not-offered' }
    asked = true
    const stopped = new Promise<'astray'>((resolve) => {
      // The cancel has to be on its way before the connection is closed.
      astray = () => void agent.notify('session/cancel', { sessionId }).catch(() => {}).then(() => setTimeout(() => resolve('astray'), 150))
    })
    const done = await Promise.race([agent.request('session/prompt', { sessionId, prompt: [{ type: 'text', text: '/usage' }] }), stopped])
    if (done === 'astray') return { state: 'not-offered' }
    // The last lines can still be on their way when the answer is called done.
    await new Promise((r) => setTimeout(r, 60))
    if (hello.agentCapabilities?.sessionCapabilities?.close) await agent.request('session/close', { sessionId }).catch(() => {})
    return { state: 'answered', text: text.trim() }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    conn.close()
  }
}
