// The search for everything, for the app's own thread. Nothing is there until somebody presses Ctrl+K: then the thread
// starts, takes in what there is, and ends when nobody searched for a few minutes.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { FindAnswer, OwnDoc } from '@shared/find'
import type { Finder, FindChat, FindWorld } from './engine'
import type { FromFind, ToFind } from './worker'

const clock = (): number => performance.timeOrigin + performance.now()
const REST_MS = 4 * 60_000
/** One answer may take long on a busy computer. A thread that says nothing for this long is let go. */
const WAIT_MS = 12_000

/** How long after a letter the next one still comes first. */
const SWIFT_MS = 3000
let swift: NodeJS.Timeout | null = null
/** While somebody types here, a letter does not queue behind what other programs work on: a busy computer otherwise lets it wait 30 to 80 ms at each hand it passes. */
function first(): void {
  const set = (n: number): void => { try { os.setPriority(n) } catch { /* not allowed here: as before */ } }
  if (swift) clearTimeout(swift)
  else set(os.constants.priority.PRIORITY_ABOVE_NORMAL)
  swift = setTimeout(() => { swift = null; set(os.constants.priority.PRIORITY_NORMAL) }, SWIFT_MS)
  swift.unref()
}

export function findWorkerFile(): string | null {
  const here = import.meta.dirname
  for (const name of here ? ['find-worker.js', 'find-worker.mjs'] : []) if (fs.existsSync(path.join(here, name))) return path.join(here, name)
  return null
}

type WithoutId<T> = T extends { id: number } ? Omit<T, 'id'> : never

export class Find {
  private worker: Worker | null = null
  private near: Finder | null = null
  private open = new Map<number, (a: FromFind | null) => void>()
  private next = 1
  private rest: NodeJS.Timeout | undefined
  private file: string | null
  private known: Promise<unknown> | null = null
  /** Letters come faster than answers now and then: only the newest one waits. */
  private waiting: { typed: string; done: (a: FindAnswer | null) => void } | null = null
  private asking = false

  /** `worker` false: the demo and the checks, which keep to one thread. */
  constructor(private opts: { dataDir: string; worker?: boolean; file?: string; restMs?: number; log?(line: string): void }) {
    this.file = opts.worker === false ? null : opts.file ?? findWorkerFile()
  }

  /** Whether anything of it is in memory. */
  get awake(): boolean { return !!this.worker || !!this.near }

  know(world: FindWorld): Promise<void> {
    const known = this.send({ op: 'know', world }).then((a) => { if (a?.error) this.opts.log?.(`Search: ${a.error}`) })
    this.known = known
    return known
  }

  /** Null: a newer letter took its place, or it was let go. */
  async find(typed: string): Promise<FindAnswer | null> {
    if (!this.known) return null
    if (process.platform === 'win32' && this.file && !process.env.ENSEMBLE_NO_SWIFT) first()
    if (this.asking) {
      this.waiting?.done(null)
      return new Promise((done) => { this.waiting = { typed, done } })
    }
    this.asking = true
    try {
      const from = clock(), a = await this.send({ op: 'find', typed, now: Date.now() })
      return a?.answer ? { ...a.answer, steps: [from, ...(a.answer.steps || []), clock()] } : null
    } finally {
      this.asking = false
      const w = this.waiting
      this.waiting = null
      if (w) void this.find(w.typed).then(w.done, () => w.done(null))
    }
  }

  close(): void {
    clearTimeout(this.rest)
    this.known = null
    this.near?.close()
    this.near = null
    const w = this.worker
    this.worker = null
    for (const done of [...this.open.values()]) done(null)
    if (!w) return
    w.removeAllListeners('exit')
    const late = setTimeout(() => void w.terminate(), 2000)
    late.unref()
    w.once('exit', () => clearTimeout(late))
    w.postMessage({ op: 'close' } satisfies ToFind)
  }

  private async send(m: WithoutId<ToFind>): Promise<FromFind | null> {
    clearTimeout(this.rest)
    this.rest = setTimeout(() => this.close(), this.opts.restMs ?? REST_MS)
    this.rest.unref()
    if (!this.file) {
      const f = (this.near ??= new (await import('./engine')).Finder(this.opts.dataDir))
      return (m.op === 'know' ? f.know(m.world).then(() => ({ id: 0 })) : f.find(m.typed, m.now).then((answer) => ({ id: 0, answer }))).catch((e: Error) => ({ id: 0, error: e.message }))
    }
    return new Promise((resolve) => {
      const w = (this.worker ??= this.start())
      if (!w) return resolve(null)
      const id = this.next++
      const done = (a: FromFind | null): void => { clearTimeout(timer); this.open.delete(id); resolve(a) }
      const timer = setTimeout(() => { done(null); if (this.worker === w) this.close() }, WAIT_MS)
      timer.unref()
      this.open.set(id, done)
      w.postMessage({ ...m, id } as ToFind)
    })
  }

  private start(): Worker | null {
    let w: Worker
    try {
      w = new Worker(this.file!, { workerData: { dataDir: this.opts.dataDir }, resourceLimits: { maxOldGenerationSizeMb: 768 } })
    } catch (e) {
      this.opts.log?.(`Search cannot start: ${(e as Error).message}`)
      this.file = null
      return null
    }
    w.unref()
    w.on('message', (a: FromFind) => this.open.get(a.id)?.(a))
    const lost = (): void => {
      if (this.worker !== w) return
      this.worker = null
      this.known = null
      for (const done of [...this.open.values()]) done(null)
    }
    w.on('error', (e) => { this.opts.log?.(`Search stopped: ${e.message}`); lost() })
    w.on('exit', lost)
    return w
  }
}

export interface DeskHost {
  dataDir: string
  worker: boolean
  chats(): FindChat[]
  names(root: string): Promise<string[]>
  /** What was said a moment ago goes into the index of the chats. */
  fresh(): Promise<void>
  notes(): string | null
  papers(): string | null
  /** A folder's documents are read from now on, beside the app. */
  read(root: string): void
  log?(line: string): void
}
/** Files are found by name in the projects of late. */
const PROJECTS = 6
/** What takes longer than this joins later: the first letters find what is there. */
const SOON_MS = 220

/** The search as the window asks for it: opened with Ctrl+K, then asked with every letter. */
export class FindDesk {
  readonly find: Find
  private own: OwnDoc[] = []
  private here = ''
  private turn = 0
  private late = false
  private asked = new Set<string>()

  constructor(private host: DeskHost) {
    this.find = new Find({ dataDir: host.dataDir, worker: host.worker, log: host.log })
  }

  /** `own`: the window's commands and settings, as words. `chatId`: the chat on screen, whose project comes first. */
  async open(own: OwnDoc[], chatId?: string | null): Promise<void> {
    const turn = ++this.turn, { host } = this
    this.own = own
    const chats = host.chats()
    this.here = chats.find((c) => c.id === chatId)?.cwd || ''
    const roots = [...new Set([this.here, ...[...chats].sort((a, b) => b.at - a.at).map((c) => c.cwd)].filter(Boolean))].slice(0, PROJECTS)
    const files: FindWorld['files'] = []
    const all = Promise.all([host.fresh().catch(() => undefined), ...roots.map((root) => host.names(root).then((names) => { files.push({ root, names }) }, () => undefined))]).then(() => true)
    const know = (): Promise<void> => this.find.know({ chats: host.chats(), files: [...files], own, notes: host.notes(), papers: host.papers() })
    const whole = await Promise.race([all, new Promise<false>((r) => { setTimeout(() => r(false), SOON_MS) })])
    if (turn !== this.turn) return
    this.late = !whole
    if (!whole) void all.then(async () => { if (turn === this.turn) { await know(); this.late = false } }).catch(() => { this.late = false })
    await know()
  }

  async ask(typed: string, chatId?: string | null): Promise<FindAnswer | null> {
    // The box was open so long that everything was put away.
    if (!this.find.awake) await this.open(this.own, chatId)
    if (typed.trim().length > 2 && this.here && !this.asked.has(this.here)) {
      this.asked.add(this.here)
      this.host.read(this.here)
    }
    const a = await this.find.find(typed)
    return a && this.late ? { ...a, reading: true } : a
  }

  /** Words were taken out of the chats: what was read from them goes too. */
  forget(): void {
    this.close()
    try { fs.rmSync(path.join(this.host.dataDir, 'cortex', 'made-before.json'), { force: true }) } catch { /* read again anyway */ }
  }

  close(): void {
    this.turn++
    this.find.close()
  }
}
