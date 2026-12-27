// The Operator inside Ensemble: one service in the main process that owns its engine (real or the
// demo stand-in), turns it on and off, keeps what the window shows (OperatorView), lines errands
// up one at a time, and streams its browser to the window while someone watches.
//
//   window ── IPC (ipc.ts) ──> OperatorService ── OperatorClient ──> engine (127.0.0.1, token)
//
// The port, the token and the process id stay here. What the window gets is OperatorView, which
// has none of them (scripts/checks/operator-shell.ts checks that).
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  OperatorApiError,
  type OperatorClient,
  type OperatorEngineStatus,
  type OperatorEvent,
  type OperatorHandoffInput,
} from '../../shared/operator-api'
import {
  OPERATOR_COMPUTER_NOTE,
  type OperatorComputerAction,
  type OperatorComputerDemoState,
  type OperatorErrandView,
  type OperatorHubEvent,
  type OperatorLicences,
  type OperatorModelsView,
  type OperatorView,
} from '../../shared/operator-ui'
import type { OperatorEngine } from './engine'
import type { DemoOperatorEngine } from './demo'
import type { DemoComputer } from './demo-computer'
import type { OperatorSandbox } from './sandbox'

export interface OperatorServiceOptions {
  engine: OperatorEngine
  /** The Operator's own computer (sandbox.ts; the demo team gets a stand-in). Absent where there is none to set up. */
  computer?: OperatorSandbox
  demo: boolean
  /** Ensemble's data folder: the on/off choice is kept in operator.json there. */
  dataDir: string
  emit(ev: OperatorHubEvent): void
  log?(line: string): void
  /** Opens a sign-in page in the system browser. */
  openExternal?(url: string): void
  /** Folders to look for the licence files in (the repo in development, resources when packaged). */
  roots?: string[]
  /** The teammate is switched on or off, and what state it is in (the hub keeps the account). */
  onTeammate?(on: boolean, state: { state: 'checking' | 'ready' | 'signed-out' | 'error'; error?: string; plan?: string }): void
}

/** The errand under way, as the runtime that runs it tells the service. */
export interface ActiveErrand {
  view: OperatorErrandView
  /** The engine turn the browser belongs to, for pictures and "Take the mouse". */
  turnId?: string
  stop(): Promise<void>
}

interface Waiter {
  chatId: string
  title: string
  since: number
  go(): void
}

const FILE = 'operator.json'

export class OperatorService {
  private enabled: boolean
  private status: OperatorEngineStatus
  private model: OperatorView['model'] = { ready: false, checked: false }
  private spend: OperatorView['spend'] = null
  private active: ActiveErrand | null = null
  private waiting: Waiter[] = []
  private listeners = new Set<(ev: OperatorEvent) => void>()
  private unsubscribe: (() => void) | null = null
  private refreshTimer: ReturnType<typeof setTimeout> | null = null
  private watching = false
  private frames: AbortController | null = null
  private framesFor: string | null = null
  private lastFrame: { image: string; at: number } | null = null
  private models: OperatorModelsView = { connections: [], selection: null, signingIn: false }
  private disposed = false
  private computerTimer: ReturnType<typeof setTimeout> | null = null

  constructor(private o: OperatorServiceOptions) {
    this.enabled = this.read().enabled === true
    this.status = o.engine.status()
    o.engine.onStatus((s) => this.onStatus(s))
    // A setup reports many small steps: the window gets at most four pictures of it a second, and always the last.
    o.computer?.onStatus?.(() => {
      this.computerTimer ??= setTimeout(() => {
        this.computerTimer = null
        this.push()
      }, 250)
    })
  }

  // ------------------------------------------------------------------ life

  /** At app start: an Operator left on starts again. Nothing starts when it is off. */
  start(): void {
    this.teammate()
    // Looking is all this does: is the computer on this PC, and how much room is there.
    void this.o.computer?.refresh?.().then(() => this.push(), () => {})
    if (this.enabled) void this.o.engine.start().catch((e) => this.o.log?.(`start failed: ${(e as Error).message}`))
  }

  async dispose(): Promise<void> {
    this.disposed = true
    this.stopFrames()
    this.unsubscribe?.()
    this.unsubscribe = null
    if (this.refreshTimer) clearTimeout(this.refreshTimer)
    if (this.computerTimer) clearTimeout(this.computerTimer)
    await this.o.engine.stop().catch(() => {})
    // The engine stops its computer when it ran; this covers one that was being set up with the Operator off.
    await this.o.computer?.stop?.().catch(() => {})
  }

  isEnabled(): boolean {
    return this.enabled
  }

  isDemo(): boolean {
    return this.o.demo
  }

  engineStatus(): OperatorEngineStatus {
    return this.o.engine.status()
  }

  /** The client, once the engine is ready. Throws OperatorApiError('not_ready') otherwise. */
  client(): OperatorClient {
    return this.o.engine.client()
  }

  /** Waits for the engine to be ready (it may be starting). Rejects with plain words when it cannot be. */
  async ready(timeoutMs = 90_000): Promise<OperatorClient> {
    if (!this.enabled) throw new OperatorApiError('not_ready', 'The Operator is turned off. Turn it on in Settings › Team and usage.')
    const s = this.o.engine.status()
    if (s.state === 'ready') return this.o.engine.client()
    if (s.state === 'failed') throw new OperatorApiError('not_ready', `The Operator could not start: ${s.error || 'its engine failed'}. See Settings › Team and usage.`)
    if (s.state === 'stopped') void this.o.engine.start().catch(() => {})
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        off()
        reject(new OperatorApiError('timeout', 'The Operator did not finish starting in time. See Settings › Team and usage.'))
      }, timeoutMs)
      const off = this.o.engine.onStatus((next) => {
        if (next.state === 'ready') {
          clearTimeout(timer)
          off()
          resolve()
        } else if (next.state === 'failed' || next.state === 'stopped') {
          clearTimeout(timer)
          off()
          reject(new OperatorApiError('not_ready', next.error ? `The Operator could not start: ${next.error}. See Settings › Team and usage.` : 'The Operator was turned off.'))
        }
      })
    })
    return this.o.engine.client()
  }

  /** Every event from the engine's stream, while it runs. */
  onEvent(listener: (ev: OperatorEvent) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async setEnabled(on: boolean): Promise<OperatorView> {
    this.enabled = on
    this.write({ enabled: on })
    this.teammate()
    if (on) {
      try {
        await this.o.engine.start()
      } catch {
        // The plain reason is in the status, and Settings shows it.
      }
    } else {
      await this.active?.stop().catch(() => {})
      for (const w of this.waiting.splice(0)) w.go()
      await this.o.engine.stop()
    }
    this.push()
    return this.view()
  }

  // ------------------------------------------------------------- errands

  /**
   * One errand at a time: the engine keeps one conversation per owner. Resolves when it is this
   * errand's turn; until then the window lists it as waiting. Aborting takes it off the list.
   */
  async turn(chatId: string, title: string, signal?: AbortSignal): Promise<void> {
    if (!this.active && !this.waiting.length) return
    await new Promise<void>((resolve, reject) => {
      const w: Waiter = { chatId, title, since: Date.now(), go: () => resolve() }
      this.waiting.push(w)
      this.push()
      signal?.addEventListener('abort', () => {
        this.waiting = this.waiting.filter((x) => x !== w)
        this.push()
        reject(new Error('stopped'))
      })
    })
  }

  /** How many errands are lined up ahead of a new one. */
  ahead(): number {
    return (this.active ? 1 : 0) + this.waiting.length
  }

  /** What is under way now, as the runtime tells it. Null when it ends: the next in line goes. */
  setActive(errand: ActiveErrand | null): void {
    const turnChanged = errand?.turnId !== this.active?.turnId
    this.active = errand
    if (!errand) {
      this.lastFrame = null
      const next = this.waiting.shift()
      if (next) next.go()
    }
    if (turnChanged || !errand) this.syncFrames()
    this.push()
  }

  update(errand: ActiveErrand): void {
    if (this.active !== errand) return
    this.syncFrames()
    this.push()
  }

  async stop(): Promise<void> {
    if (this.active) return this.active.stop()
    if (this.o.engine.status().state === 'ready') await this.o.engine.client().stopAll()
  }

  // ---------------------------------------------------------------- view

  view(): OperatorView {
    const s = this.o.engine.status()
    return {
      enabled: this.enabled,
      engine: { state: s.state, error: s.error, readyMs: s.readyMs, restarts: s.restarts },
      model: { ...this.model },
      errand: this.active ? structuredClone(this.active.view) : null,
      queue: this.waiting.map((w) => ({ chatId: w.chatId, title: w.title, since: w.since })),
      spend: this.spend ? { ...this.spend, daily: [...this.spend.daily] } : null,
      computer: { ready: !!this.o.computer?.ready(), note: OPERATOR_COMPUTER_NOTE, ...(this.o.computer?.status ? { status: this.o.computer.status() } : {}) },
      demo: this.o.demo,
    }
  }

  private push(): void {
    if (this.disposed) return
    this.o.emit({ type: 'operator', view: this.view() })
    this.teammate()
  }

  /** The teammate's line in the roster follows the engine and the model. */
  private teammate(): void {
    const s = this.o.engine.status()
    const state = !this.enabled ? 'signed-out' : s.state === 'ready' ? 'ready' : s.state === 'failed' ? 'error' : s.state === 'stopped' ? 'signed-out' : 'checking'
    const plan = s.state === 'ready' ? (this.model.checked && !this.model.ready ? 'No model yet' : this.model.name || undefined) : undefined
    this.o.onTeammate?.(this.enabled, { state, ...(s.error ? { error: s.error } : {}), ...(plan ? { plan } : {}) })
  }

  private onStatus(s: OperatorEngineStatus): void {
    this.status = s
    if (s.state === 'ready') {
      this.subscribe()
      void this.refresh()
    } else if (s.state !== 'starting') {
      this.unsubscribe?.()
      this.unsubscribe = null
      if (s.state !== 'stopping') this.model = { ready: false, checked: false }
    }
    this.push()
  }

  private subscribe(): void {
    if (this.unsubscribe) return
    try {
      const client = this.o.engine.client()
      this.unsubscribe = client.subscribe((ev) => {
        if (ev.type === 'refresh') this.refreshSoon()
        for (const l of this.listeners) {
          try {
            l(ev)
          } catch (e) {
            this.o.log?.(`event listener failed: ${(e as Error).message}`)
          }
        }
      })
    } catch {
      // not ready after all; the next status change subscribes
    }
  }

  private refreshSoon(): void {
    if (this.refreshTimer) return
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null
      void this.refresh()
    }, 400)
  }

  /** Re-reads what the window shows from the engine: the model it thinks with, and the month's spend. */
  async refresh(): Promise<void> {
    let client: OperatorClient
    try {
      client = this.o.engine.client()
    } catch {
      return
    }
    try {
      const st = await client.state()
      const c = st.configuration
      this.model = { ready: !!c.llmReady, checked: true, provider: c.llmReady ? c.provider : undefined, name: c.llmReady ? c.model : undefined }
    } catch (e) {
      this.o.log?.(`state failed: ${(e as Error).message}`)
    }
    try {
      const t = await client.trust()
      this.spend = { month: t.month.spentUsd, forecast: t.month.forecastUsd, limit: t.limit?.monthlyUsd ?? null, reached: !!t.limit?.reached, unpriced: t.month.unpriced, daily: [...(t.month.daily || [])] }
    } catch (e) {
      this.o.log?.(`trust failed: ${(e as Error).message}`)
    }
    this.push()
  }

  // ---------------------------------------------------------------- browser

  /** The window wants the Operator's browser pictures (it has Live open), or no longer does. */
  watch(on: boolean): void {
    this.watching = on
    if (on && this.lastFrame) this.o.emit({ type: 'operator-frame', ...this.lastFrame })
    this.syncFrames()
  }

  private syncFrames(): void {
    const a = this.active
    // The real engine sends pictures only while it hands its browser over; the stand-in always does.
    const want = this.watching && !!a?.turnId && (this.o.demo || a.view.browser.handoff)
    const key = want ? `${a!.turnId}` : null
    if (key === this.framesFor) return
    this.stopFrames()
    if (!key || !a?.turnId) return
    this.framesFor = key
    const turnId = a.turnId
    const ctrl = new AbortController()
    this.frames = ctrl
    const viewId = randomUUID()
    let client: OperatorClient
    try {
      client = this.o.engine.client()
    } catch {
      return
    }
    void client
      .browserFrames(
        turnId,
        (f) => {
          const image = `data:${mimeOf(f.image)};base64,${Buffer.from(f.image).toString('base64')}`
          this.lastFrame = { image, at: Date.now() }
          if (this.watching) this.o.emit({ type: 'operator-frame', image, at: this.lastFrame.at })
          void client.frameAck(turnId, viewId).catch(() => {})
        },
        { viewId, signal: ctrl.signal },
      )
      .catch((e) => this.o.log?.(`browser pictures stopped: ${(e as Error).message}`))
      .finally(() => {
        if (this.frames !== ctrl) return
        this.frames = null
        this.framesFor = null
        // Still wanted (the stream ended by itself): try again shortly.
        if (!ctrl.signal.aborted && !this.disposed) setTimeout(() => this.syncFrames(), 1500)
      })
  }

  private stopFrames(): void {
    this.frames?.abort()
    this.frames = null
    this.framesFor = null
  }

  private handoffTurn(): string {
    const a = this.active
    if (!a?.turnId || !a.view.browser.handoff) throw new OperatorApiError('locked', 'The Operator has not handed its browser over. It does when it needs you to sign in or check something.')
    return a.turnId
  }

  async input(inputs: OperatorHandoffInput[]): Promise<{ copiedText?: string }> {
    return this.o.engine.client().browserInput(this.handoffTurn(), inputs)
  }

  async navigate(action: 'back' | 'reload'): Promise<void> {
    return this.o.engine.client().browserNavigate(this.handoffTurn(), action)
  }

  async done(): Promise<void> {
    await this.o.engine.client().browserDone(this.handoffTurn())
  }

  // ---------------------------------------------------------------- settings

  async setLimit(monthlyUsd: number): Promise<OperatorView> {
    if (!Number.isFinite(monthlyUsd) || monthlyUsd < 0 || monthlyUsd > 100_000) throw new Error('Give a monthly limit in dollars, from 0 up.')
    await this.o.engine.client().setLimits({ monthlyUsd: Math.round(monthlyUsd * 100) / 100 })
    await this.refresh()
    return this.view()
  }

  async readModels(): Promise<OperatorModelsView> {
    const raw = await this.o.engine.client().request<RawModels>('GET', '/api/models')
    this.models = { ...modelsView(raw), signingIn: this.models.signingIn, error: this.models.error }
    return this.models
  }

  async addKey(provider: string, key: string): Promise<OperatorModelsView> {
    const k = key.trim()
    if (k.length < 8) throw new Error('That key looks too short.')
    try {
      const raw = await this.o.engine.client().request<RawModels>('POST', '/api/models/keys', { provider, key: k })
      await this.selectFirst(raw)
      this.models.error = undefined
    } catch (e) {
      this.models.error = plainError(e, 'The key was not accepted.')
    }
    await this.refresh()
    return this.readModels()
  }

  /** ChatGPT sign-in: the engine makes the sign-in page, the system browser shows it, and this waits for the answer. */
  async signIn(): Promise<OperatorModelsView> {
    const client = this.o.engine.client()
    const started = await client.request<{ url: string; attempt: string }>('POST', '/api/models/oauth', { provider: 'openai' })
    if (/^https:\/\//.test(started.url)) this.o.openExternal?.(started.url)
    this.models = { ...this.models, signingIn: true, error: undefined }
    void (async () => {
      const until = Date.now() + 10 * 60_000
      while (Date.now() < until && !this.disposed) {
        await new Promise((r) => setTimeout(r, this.o.demo ? 300 : 2000))
        let st: { status: string; error?: string }
        try {
          st = await client.request('GET', `/api/models/oauth/status/${encodeURIComponent(started.attempt)}`)
        } catch (e) {
          st = { status: 'failed', error: plainError(e, 'The sign-in stopped.') }
        }
        if (st.status === 'waiting') continue
        this.models.signingIn = false
        if (st.status !== 'connected') this.models.error = st.error || 'The sign-in did not finish.'
        else {
          try {
            await this.selectFirst(await client.request<RawModels>('GET', '/api/models'))
          } catch {
            /* the selection stays as the engine set it */
          }
        }
        await this.refresh()
        return
      }
      this.models.signingIn = false
      this.models.error = 'The sign-in took longer than 10 minutes and was given up.'
    })()
    return this.models
  }

  async selectModel(connectionId: string, modelId: string): Promise<OperatorModelsView> {
    await this.o.engine.client().request('PUT', '/api/models/selection', { connectionId, modelId, effort: 'medium' })
    await this.refresh()
    return this.readModels()
  }

  /** With nothing chosen yet, the first model of the newest connection is the one it thinks with. */
  private async selectFirst(raw: RawModels): Promise<void> {
    if (raw.selection) return
    const c = [...(raw.connections || [])].reverse().find((x) => x.status === 'connected' && x.models?.length)
    if (!c) return
    const m = c.models![0]
    const effort = m.efforts?.includes('medium') ? 'medium' : m.efforts?.[0] || 'medium'
    await this.o.engine.client().request('PUT', '/api/models/selection', { connectionId: c.id, modelId: m.id, effort })
  }

  /** The demo team's stand-in in a given state (screenshots and checks). */
  async demo(state: 'ready' | 'no-model' | 'failed' | 'off'): Promise<OperatorView> {
    if (!this.o.demo) throw new Error('Only the demo team has a stand-in Operator.')
    const engine = this.o.engine as DemoOperatorEngine
    if (state === 'off') return this.setEnabled(false)
    engine.setMode(state)
    if (!this.enabled) await this.setEnabled(true)
    else if (state !== 'failed' && engine.status().state !== 'ready') await this.o.engine.start().catch(() => {})
    await this.refresh()
    this.push()
    return this.view()
  }

  // ------------------------------------------------------------ its computer

  /**
   * Settings' buttons for the Operator's computer. Returns at once with the view; a setup goes on
   * in the background and each step arrives as a new view.
   */
  async computer(action: OperatorComputerAction): Promise<OperatorView> {
    const c = this.o.computer
    if (!c?.status) throw new Error('The Operator’s computer cannot be set up here.')
    if (action === 'setup') {
      if (!c.ensure) throw new Error('The Operator’s computer cannot be set up here.')
      void c.ensure().then(
        async () => {
          // Set up while the Operator is off: it is left stopped and starts with the Operator.
          if (!this.enabled || this.o.engine.status().state === 'stopped') await c.stop?.().catch(() => {})
          this.push()
        },
        (e: unknown) => {
          this.o.log?.(`computer: ${(e as Error).message}`)
          this.push()
        },
      )
    } else if (action === 'cancel') c.cancel?.()
    else if (action === 'remove') {
      if (this.active) throw new Error('The Operator is in the middle of an errand. Stop it first, then remove its computer.')
      const was = c.ready()
      await c.remove?.()
      if (was && this.o.engine.status().state === 'ready') this.o.engine.computerFailed('The Operator’s computer is not set up. Set it up in Settings › Team and usage.', 'not-installed')
    } else await c.refresh?.()
    this.push()
    return this.view()
  }

  /** The demo team's stand-in computer in a given state (screenshots and checks). */
  async computerDemo(state: OperatorComputerDemoState): Promise<OperatorView> {
    if (!this.o.demo) throw new Error('Only the demo team has a stand-in computer.')
    ;(this.o.computer as DemoComputer).setDemo(state)
    this.push()
    return this.view()
  }

  // ---------------------------------------------------------------- licences

  licences(): OperatorLicences {
    const roots = this.o.roots?.length ? this.o.roots : [process.cwd()]
    const find = (...names: string[]): string | null => {
      for (const root of roots) for (const n of names) if (fs.existsSync(path.join(root, n))) return fs.readFileSync(path.join(root, n), 'utf8')
      return null
    }
    const missing = 'This file is missing from this installation. The licence text is at https://www.apache.org/licenses/LICENSE-2.0'
    return {
      operator: {
        name: 'The Operator',
        license: find(path.join('vendor', 'operator', 'LICENSE'), path.join('operator', 'LICENSE')) || missing,
        notice: find(path.join('vendor', 'operator', 'NOTICE'), path.join('operator', 'NOTICE')) || 'The NOTICE file is missing from this installation.',
      },
      ensemble: { name: 'Ensemble', license: find('LICENSE', 'LICENSE.txt') || 'MIT License. The file is missing from this installation.' },
    }
  }

  // ---------------------------------------------------------------- storage

  private read(): { enabled?: boolean } {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.o.dataDir, FILE), 'utf8')) as { enabled?: boolean }
    } catch {
      return {}
    }
  }

  private write(v: { enabled: boolean }): void {
    try {
      fs.mkdirSync(this.o.dataDir, { recursive: true })
      fs.writeFileSync(path.join(this.o.dataDir, FILE), JSON.stringify(v))
    } catch (e) {
      this.o.log?.(`could not save the on/off choice: ${(e as Error).message}`)
    }
  }
}

interface RawModels {
  connections?: Array<{ id: string; provider: string; method: 'api_key' | 'subscription' | 'oauth'; label: string; status: 'connected' | 'loading' | 'reconnect'; keyEnding?: string; models?: Array<{ id: string; name: string; efforts?: string[] }> }>
  selection?: { connectionId: string; modelId: string } | null
}

function modelsView(raw: RawModels): OperatorModelsView {
  return {
    connections: (raw.connections || []).map((c) => ({
      id: c.id,
      provider: c.provider,
      label: c.label,
      method: c.method,
      status: c.status,
      ...(c.keyEnding ? { keyEnding: c.keyEnding } : {}),
      models: (c.models || []).map((m) => ({ id: m.id, name: m.name })),
    })),
    selection: raw.selection ? { connectionId: raw.selection.connectionId, modelId: raw.selection.modelId } : null,
    signingIn: false,
  }
}

function plainError(e: unknown, fallback: string): string {
  const m = (e as Error)?.message || ''
  // Never pass on an address or a path.
  return m && !/https?:\/\/|[A-Z]:\\|127\.0\.0\.1/.test(m) ? m.slice(0, 200) : fallback
}

function mimeOf(bytes: Uint8Array): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png'
  if (bytes[0] === 0x52 && bytes[1] === 0x49) return 'image/webp'
  return 'image/jpeg'
}
