// The Operator engine: the vendored open-source agent server running inside Ensemble.
//
//   Ensemble main ── start()/stop() ──> utility process "Operator engine" (127.0.0.1:<random>, launch token)
//                                         └─ PostgreSQL: bundled native binaries, own data folder, UTF8
//
// Nothing here talks to the network except 127.0.0.1. The token and the port live in this
// process only; the renderer reaches the engine through the client over IPC (OpShell).
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  OperatorApiError,
  type OperatorClient,
  type OperatorEngineStatus,
} from '../../shared/operator-api'
import { createOperatorClient } from './client'
import { startHost, type EngineHost } from './host'
import { loadIdentity, type SecretBox } from './identity'
import { noSandbox, type OperatorSandbox } from './sandbox'
import { COMPUTER_ERRORS } from '../../shared/operator-computer'


export interface OperatorEngineOptions {
  /** Ensemble's data folder for the Operator, e.g. <userData>/operator. Created if absent. */
  dataDir: string
  /** One line of the engine's story for Ensemble's log. */
  log?: (line: string) => void
  /** The folder holding vendor/operator. Default: next to the app (dev) or in resources (packaged). */
  vendorRoot?: string
  /** The folder that holds postgres/bin. Default: <repo>/.operator-runtime (dev) or resources/operator-runtime. */
  runtimeRoot?: string
  /** 'auto' = utility process inside Electron, child process outside it (checks). */
  host?: 'auto' | 'utility-process' | 'child-process'
  /** Electron binary used as Node by the child-process host. */
  electronBinary?: string
  /** Seals the vault key at rest (Electron safeStorage). Without it the key is kept in a file. */
  secretBox?: SecretBox
  /** The computer the Operator works on (phase 4). Default: none installed. */
  sandbox?: OperatorSandbox
  /** Keep the engine's local per-turn model-call log (own database, never sent anywhere). Default true. */
  localTraces?: boolean
  /** How long start() waits for the first healthy answer. Default 120 s. */
  startTimeoutMs?: number
  /** Restart an engine that died by itself, at most 3 times a minute. Default true. */
  autoRestart?: boolean
}

export interface OperatorEngine {
  start(): Promise<OperatorEngineStatus>
  stop(): Promise<void>
  status(): OperatorEngineStatus
  onStatus(listener: (status: OperatorEngineStatus) => void): () => void
  /** The typed client. Throws OperatorApiError('not_ready') unless the engine is ready. */
  client(): OperatorClient
  /** The Operator's computer became usable (or failed to): lets browser and workspace tools through. Phase 4. */
  computerReady(environment: Record<string, string>): void
  computerFailed(message: string, code?: string): void
}

interface Database {
  url: string
  close(): Promise<void>
}

/** The environment the engine process gets: nothing of Ensemble's own, only what Windows itself needs. */
function baseEnvironment(): Record<string, string> {
  const keep = ['SystemRoot', 'windir', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'ProgramFiles', 'COMSPEC', 'PATHEXT', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'COMPUTERNAME']
  const env: Record<string, string> = {}
  for (const key of keep) {
    const value = process.env[key] ?? process.env[key.toUpperCase()]
    if (value) env[key] = value
  }
  const root = env.SystemRoot || 'C:\\Windows'
  env.PATH = `${path.join(root, 'System32')};${root}`
  return env
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo
      server.close(() => resolve(port))
    })
  })
}

export function createOperatorEngine(options: OperatorEngineOptions): OperatorEngine {
  const log = options.log ?? ((line: string) => console.log(`[operator] ${line}`))
  const sandbox = options.sandbox ?? noSandbox
  const listeners = new Set<(status: OperatorEngineStatus) => void>()
  let status: OperatorEngineStatus = { state: 'stopped', restarts: 0 }
  let host: EngineHost | undefined
  let database: Database | undefined
  let client: OperatorClient | undefined
  let starting: Promise<OperatorEngineStatus> | undefined
  let stopping: Promise<void> | undefined
  let wanted = false
  let restartTimes: number[] = []

  const set = (next: Partial<OperatorEngineStatus>) => {
    status = { ...status, ...next }
    for (const listener of listeners) {
      try {
        listener({ ...status })
      } catch {
        // a listener must not break the engine
      }
    }
  }

  // The Operator's computer says when it can be used: the engine's browser and workspace tools wait for that.
  let computerTold = false
  sandbox.onStatus?.((next) => {
    if (next.phase === 'ready' && status.state === 'ready') {
      computerTold = true
      host?.postMessage({ type: 'nod-runtime', environment: sandbox.environment() })
    } else if (next.phase !== 'ready' && computerTold) {
      // It was stopped, removed, or ended on its own: the engine stops counting on it.
      computerTold = false
      host?.postMessage({ type: 'nod-runtime', error: { message: COMPUTER_ERRORS.stoppedItself } })
    }
  })
  async function wakeComputer() {
    try {
      const seen = await sandbox.refresh?.()
      if (seen?.phase !== 'stopped' || !wanted) return
      log('computer: starting')
      await sandbox.ensure?.()
      log('computer: ready')
    } catch (error) {
      log(`computer: ${(error as Error).message}`)
      host?.postMessage({ type: 'nod-runtime', error: { message: (error as Error).message } })
    }
  }

  const vendorRoot = () => options.vendorRoot ?? defaultRoots().vendorRoot
  const runtimeRoot = () => options.runtimeRoot ?? defaultRoots().runtimeRoot

  function defaultRoots() {
    // Packaged: resources/operator and resources/operator-runtime. Dev: the repo that holds this file's app.
    const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
    const packaged = !!process.versions.electron && !!resources && fs.existsSync(path.join(resources, 'operator', 'ensemble-entry.mjs'))
    if (packaged) return { vendorRoot: path.join(resources!, 'operator'), runtimeRoot: path.join(resources!, 'operator-runtime') }
    const repo = process.env.ENSEMBLE_REPO || process.cwd()
    return { vendorRoot: path.join(repo, 'vendor', 'operator'), runtimeRoot: path.join(repo, '.operator-runtime') }
  }

  async function openDatabase(signal?: AbortSignal): Promise<Database> {
    const module = (await import(/* @vite-ignore */ pathToFileURL(path.join(vendorRoot(), 'desktop', 'runtime', 'database.mjs')).href)) as {
      openDatabase(input: { dataRoot: string; resourcesPath: string; signal?: AbortSignal; onEvent?: (event: { event: string; error?: unknown }) => void }): Promise<Database>
    }
    return module.openDatabase({
      dataRoot: options.dataDir,
      resourcesPath: runtimeRoot(),
      signal,
      onEvent: (event) => log(`database: ${event.event}${event.error ? ` (${(event.error as Error).message ?? event.error})` : ''}`),
    })
  }

  async function launch(): Promise<OperatorEngineStatus> {
    const began = Date.now()
    fs.mkdirSync(options.dataDir, { recursive: true })
    const entry = path.join(vendorRoot(), 'ensemble-entry.mjs')
    if (!fs.existsSync(entry)) throw new Error('The Operator engine files are missing from this installation.')
    if (!fs.existsSync(path.join(runtimeRoot(), 'postgres', 'bin', 'pg_ctl.exe')) && process.platform === 'win32')
      throw new Error('The Operator’s database files are missing (run scripts/operator/fetch-postgres.mjs).')

    set({ state: 'starting', error: undefined, readyMs: undefined, port: undefined, pid: undefined })
    const identity = await loadIdentity(options.dataDir, options.secretBox)
    database = await openDatabase()
    log(`database up after ${Date.now() - began} ms`)

    const port = await freePort()
    const token = randomBytes(32).toString('base64url')
    const dataRoot = path.resolve(options.dataDir)
    const env: Record<string, string> = {
      ...baseEnvironment(),
      NODE_ENV: 'production',
      NOD_DESKTOP: 'true',
      NOD_HOST: '127.0.0.1',
      PORT: String(port),
      NOD_PUBLIC_URL: `http://127.0.0.1:${port}`,
      NOD_DESKTOP_OWNER_ID: identity.ownerId,
      NOD_DESKTOP_AUTH_TOKEN: token,
      NOD_DATA_ROOT: dataRoot,
      NOD_VAULT_KEY: identity.vaultKey,
      DATABASE_URL: database.url,
      PI_CODING_AGENT_DIR: path.join(dataRoot, 'pi'),
      // The build has no telemetry code. These are belt and braces for anything inherited.
      NOD_ANALYTICS_ENABLED: 'false',
      NOD_LOCAL_TRACES: options.localTraces === false ? 'false' : 'true',
      DO_NOT_TRACK: '1',
      // The names of its two containers in its own computer (the same whether or not that computer is set up yet).
      ...sandbox.launchEnvironment?.(),
    }
    const created = await startHost({
      entry,
      cwd: vendorRoot(),
      env,
      mode: options.host,
      electronBinary: options.electronBinary ?? (process.versions.electron ? process.execPath : undefined),
      serviceName: 'Operator engine',
    })
    host = created
    let output = ''
    created.onOutput((stream, text) => {
      for (const line of text.split(/\r?\n/)) if (line.trim()) log(`engine ${stream === 'stderr' ? 'err' : 'out'}: ${line.slice(0, 500).replaceAll(token, '<token>')}`)
      if (stream === 'stderr') output = (output + text).slice(-2000)
    })
    const exited = new Promise<number | null>((resolve) =>
      created.onExit((code) => {
        resolve(code)
        void onExit(created, code, output)
      }),
    )
    created.onMessage((message) => {
      const type = (message as { type?: string } | null)?.type
      if (type === 'nod-starting') log(`engine step: ${(message as { step?: string }).step}`)
    })
    set({ pid: created.pid, host: created.kind })

    const candidate = createOperatorClient({ baseUrl: `http://127.0.0.1:${port}`, token, timeoutMs: 5000 })
    const deadline = began + (options.startTimeoutMs ?? 120_000)
    let died: number | null | undefined
    void exited.then((code) => (died = code))
    for (;;) {
      if (died !== undefined) throw new Error(`The Operator engine stopped while starting (code ${died}).${summarise(output)}`)
      if (Date.now() > deadline) throw new Error('The Operator engine did not become ready in time.')
      try {
        await candidate.health()
        break
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    client = createOperatorClient({ baseUrl: `http://127.0.0.1:${port}`, token })
    const readyMs = Date.now() - began
    log(`ready on 127.0.0.1:${port} after ${readyMs} ms (${created.kind}, pid ${created.pid})`)
    computerTold = sandbox.ready()
    if (computerTold) created.postMessage({ type: 'nod-runtime', environment: sandbox.environment() })
    set({ state: 'ready', port, readyMs })
    // A computer that is set up but not running comes up beside the engine; the engine does not wait for it.
    if (!sandbox.ready()) void wakeComputer()
    return { ...status }
  }

  function summarise(output: string) {
    const line = output.split(/\r?\n/).reverse().find((entry) => /^(?:\w*Error)/.test(entry))
    return line ? ` ${line.replace(/https?:\/\/\S+/g, '<url>').slice(0, 200)}` : ''
  }

  async function closeDatabase() {
    const db = database
    database = undefined
    if (!db) return
    try {
      await db.close()
    } catch (error) {
      log(`database stop failed: ${(error as Error).message}`)
    }
  }

  async function onExit(which: EngineHost, code: number | null, output: string) {
    if (host !== which) return
    host = undefined
    client = undefined
    if (stopping || !wanted) return
    log(`engine exited with code ${code}${summarise(output)}`)
    const now = Date.now()
    restartTimes = restartTimes.filter((time) => now - time < 60_000)
    if (options.autoRestart !== false && status.state === 'ready' && restartTimes.length < 3) {
      restartTimes.push(now)
      set({ state: 'starting', restarts: status.restarts + 1, port: undefined, pid: undefined })
      await closeDatabase()
      starting = launch().catch(async (error) => {
        await closeDatabase()
        set({ state: 'failed', error: (error as Error).message })
        return { ...status }
      })
      await starting
      starting = undefined
      return
    }
    await closeDatabase()
    set({ state: 'failed', error: `The Operator engine stopped${Number.isInteger(code) ? ` (code ${code})` : ''}.${summarise(output)}`, port: undefined, pid: undefined })
  }

  const engine: OperatorEngine = {
    start() {
      if (stopping) return stopping.then(() => engine.start())
      if (status.state === 'ready') return Promise.resolve({ ...status })
      wanted = true
      starting ??= launch()
        .catch(async (error) => {
          log(`start failed: ${(error as Error).message}`)
          const stuck = host
          host = undefined
          stuck?.kill()
          await closeDatabase()
          set({ state: 'failed', error: (error as Error).message, port: undefined, pid: undefined })
          throw new OperatorApiError('server', (error as Error).message)
        })
        .finally(() => {
          starting = undefined
        })
      return starting
    },

    stop() {
      stopping ??= (async () => {
        wanted = false
        try {
          await starting?.catch(() => {})
        } catch {
          // already reported by start()
        }
        if (status.state === 'stopped' && !host && !database) return
        set({ state: 'stopping' })
        const current = host
        host = undefined
        client = undefined
        if (current) {
          await new Promise<void>((resolve) => {
            let done = false
            const finish = () => {
              if (!done) {
                done = true
                clearTimeout(grace)
                clearTimeout(hard)
                resolve()
              }
            }
            current.onExit(finish)
            // First ask nicely (the engine closes its queue and pool), then insist.
            current.postMessage({ type: 'ensemble-stop' })
            const grace = setTimeout(() => current.kill(), 8000)
            const hard = setTimeout(finish, 15_000)
          })
        }
        await closeDatabase()
        // Its computer goes quiet with it. Nothing is deleted, and a setup under way keeps what it has built.
        await sandbox.stop?.().catch((error: unknown) => log(`computer: ${(error as Error).message}`))
        set({ state: 'stopped', port: undefined, pid: undefined, error: undefined })
        log('stopped')
      })().finally(() => {
        stopping = undefined
      })
      return stopping
    },

    status: () => ({ ...status }),
    onStatus(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    client() {
      if (!client || status.state !== 'ready') throw new OperatorApiError('not_ready', 'The Operator is not running.')
      return client
    },
    computerReady(environment) {
      host?.postMessage({ type: 'nod-runtime', environment })
    },
    computerFailed(message, code) {
      host?.postMessage({ type: 'nod-runtime', error: { message, code } })
    },
  }
  return engine
}
