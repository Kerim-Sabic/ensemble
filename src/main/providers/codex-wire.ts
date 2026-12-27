import { spawn, type ChildProcess } from 'node:child_process'
import { hideSecrets } from '../vercel70'
import { withTemp } from '../storage/temp'
import { codexEnv } from './codex'

// One running `codex app-server`: a line of JSON each way over its own standard input and output. This file only
// carries messages; what they mean to an agent is in codex-live.ts. The shapes are copied by hand from the
// protocol of codex-cli 0.177.3, only the fields the app reads.

export interface TokenCount { totalTokens?: number; inputTokens?: number; cachedInputTokens?: number; cacheWriteInputTokens?: number; outputTokens?: number; reasoningOutputTokens?: number }
export interface TurnFailure { message: string; codexErrorInfo?: unknown; additionalDetails?: string | null }
export interface FileChangeRow { path: string; kind: { type: string } | string; diff?: string }
/** A step of a turn. One loose shape: which fields are there depends on `type`. */
export interface LiveItem {
  type: string
  id: string
  clientId?: string | null
  text?: string
  /** What a message of the agent's is, where the model says so: commentary, partial_answer or final_answer. */
  phase?: string | null
  summary?: string[]
  command?: string
  aggregatedOutput?: string | null
  exitCode?: number | null
  status?: string
  changes?: FileChangeRow[]
  server?: string
  tool?: string
  arguments?: unknown
  result?: { content?: { type: string; text?: string; data?: string }[]; structuredContent?: unknown } | null
  error?: { message: string } | null
  query?: string
  action?: unknown
  savedPath?: string
}
export type SandboxPolicy = { type: 'dangerFullAccess' } | { type: 'readOnly'; networkAccess: boolean }
  | { type: 'workspaceWrite'; writableRoots: string[]; networkAccess: boolean; excludeTmpdirEnvVar: boolean; excludeSlashTmp: boolean }
export type UserInput = { type: 'text'; text: string; text_elements: [] } | { type: 'localImage'; path: string }

/** What the program answered when it refused a request. */
export class WireError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message)
  }
}
/** The program is not there (any more), or did not answer in time. */
export class WireGone extends Error {}

export interface WireHandlers {
  note(method: string, params: Record<string, unknown>): void
  /** The program asks something and waits. Throwing answers it with an error. */
  ask(method: string, params: Record<string, unknown>): Promise<unknown>
  gone(why: string): void
}

/** How long a program told to finish gets before it is ended. Closing its input normally ends it within 50 ms. */
const CLOSE_MS = 1500

export class CodexWire {
  /** Checks put a scripted program here. */
  static launch: (executable: string, env: Record<string, string>) => ChildProcess = (executable, env) =>
    // No working folder of its own: a program that stays would otherwise keep an agent's folder from being removed on Windows.
    spawn(executable, ['app-server'], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })

  /** Every program that runs now, so a check can see that none is left. */
  static readonly running = new Set<CodexWire>()

  dead = false
  /** Settles once the program has really ended. */
  readonly ended: Promise<void>
  private child: ChildProcess
  private seq = 1
  private waiting = new Map<number, { ok(v: unknown): void; no(e: Error): void }>()
  private parts: string[] = []
  private errors = ''
  private closing = false

  constructor(executable: string, configDir: string | null, private on: WireHandlers, temp?: string) {
    this.child = CodexWire.launch(executable, withTemp(codexEnv(configDir), temp))
    CodexWire.running.add(this)
    this.ended = new Promise((resolve) => {
      const over = (why: string): void => {
        CodexWire.running.delete(this)
        this.lost(why)
        resolve()
      }
      this.child.once('error', (e) => over(`The ChatGPT program could not start: ${e.message}`))
      this.child.once('exit', (code, signal) => {
        // Its last words go into the chat, and may quote a setting or an address with a key in it.
        const said = hideSecrets(this.errors.trim().split('\n').pop() || '', [], 400)
        over(`The ChatGPT program stopped unexpectedly (${signal ? `signal ${signal}` : `exited with code ${code ?? 1}`})${said ? `: ${said}` : ''}`)
      })
    })
    this.child.stdin?.on('error', () => undefined)
    this.child.stdout?.setEncoding('utf8')
    this.child.stdout?.on('data', (d: string) => this.read(d))
    this.child.stderr?.setEncoding('utf8')
    this.child.stderr?.on('data', (d: string) => {
      this.errors = (this.errors + d).slice(-2000)
    })
  }

  /** A line can be megabytes long (pictures a tool returned), so its pieces are joined once, at its end. */
  private read(chunk: string): void {
    let from = 0
    let at: number
    while ((at = chunk.indexOf('\n', from)) >= 0) {
      this.parts.push(chunk.slice(from, at))
      const line = this.parts.join('')
      this.parts = []
      from = at + 1
      this.line(line)
    }
    if (from < chunk.length) this.parts.push(chunk.slice(from))
  }

  private line(line: string): void {
    let m: { id?: number | string; method?: string; params?: Record<string, unknown>; result?: unknown; error?: { code?: number; message?: string } }
    try {
      m = JSON.parse(line)
    } catch {
      return // A log line, not a message.
    }
    if (!m || typeof m !== 'object' || (m.method !== undefined && typeof m.method !== 'string')) return
    if (m.method && m.id !== undefined) {
      const id = m.id
      // Always answered: a request left hanging would hold the agent for good.
      void Promise.resolve()
        .then(() => this.on.ask(m.method!, m.params || {}))
        .then((result) => this.write({ id, result }), (e: Error) => this.write({ id, error: { code: -32601, message: e.message } }))
    } else if (m.method) {
      if (this.closing) return
      try {
        this.on.note(m.method, m.params || {})
      } catch {
        /* Not the shape this app knows: a message it cannot read is no reason to fall over. */
      }
    } else if (typeof m.id === 'number') {
      const w = this.waiting.get(m.id)
      this.waiting.delete(m.id)
      if (m.error) w?.no(new WireError(m.error.message || 'The ChatGPT program refused the request.', m.error.code))
      else w?.ok(m.result)
    }
  }

  private write(m: unknown): void {
    if (!this.dead && this.child.stdin?.writable) this.child.stdin.write(`${JSON.stringify(m)}\n`)
  }

  notify(method: string): void {
    this.write({ method })
  }

  call<T>(method: string, params: unknown, ms: number): Promise<T> {
    if (this.dead || this.closing) return Promise.reject(new WireGone('The ChatGPT program is not running.'))
    return new Promise<T>((resolve, reject) => {
      const id = this.seq++
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        reject(new WireGone(`The ChatGPT program did not answer ${method} within ${Math.round(ms / 1000)} seconds.`))
      }, ms)
      this.waiting.set(id, {
        ok: (v) => { clearTimeout(timer); resolve(v as T) },
        no: (e) => { clearTimeout(timer); reject(e) },
      })
      this.write({ id, method, params })
    })
  }

  private lost(why: string): void {
    if (this.dead) return
    this.dead = true
    for (const w of this.waiting.values()) w.no(new WireGone(why))
    this.waiting.clear()
    if (!this.closing) this.on.gone(why)
  }

  /**
   * Lets the program go. Closing its input makes it stop its commands, finish writing the conversation and leave by
   * itself, also when the app is gone a moment later; one that does not is ended.
   */
  close(): Promise<void> {
    if (this.closing || this.dead) return this.ended
    this.closing = true
    for (const w of this.waiting.values()) w.no(new WireGone('The ChatGPT program was let go.'))
    this.waiting.clear()
    try {
      this.child.stdin?.end()
    } catch {
      /* already closed */
    }
    const timer = setTimeout(() => this.kill(), CLOSE_MS)
    void this.ended.then(() => clearTimeout(timer))
    return this.ended
  }

  /** Ends the program at once. On Windows the commands it started belong to its job and end with it. */
  kill(): void {
    try {
      this.child.kill()
    } catch {
      /* already gone */
    }
  }
}
