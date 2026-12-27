// The way back as the app uses it: told when a request starts and when its chat falls quiet, asked what can be put
// back. Nothing that sends a message waits for it. The work is in a thread of its own (worker.ts).
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { GONE, undoneNote, type UndoDiff, type UndoPreview, type UndoRequest, type UndoResult } from '@shared/undo'
import { type Moment, type TimePlan, type TimeResult, type Timeline, doneWords, wentBackNote } from '@shared/time'
import type { Keeper } from '../storage/storage'
import { type Closing, Engine, type Held, type Joined, type Joining, type Listed, type Marking, type Opening } from './engine'
import type { Kept } from '../culprit'
import { lineOf, type LineRec, type RawMoment, wayTo } from './line'
import type { RecFile } from './record'
import { Store } from './store'
import { type Evidence, Steps } from './steps'
import type { Picture } from './take'
import type { FromUndo, ToUndo } from './worker'

export type { Work } from './record'

/** The chat counts as quiet once nobody has been at work for this long. */
const QUIET_MS = 1200

export function undoWorkerFile(): string | null {
  const here = import.meta.dirname
  for (const name of here ? ['undo-worker.js', 'undo-worker.mjs'] : []) {
    const p = path.join(here, name)
    if (fs.existsSync(p)) return p
  }
  return null
}

export interface UndoHost {
  dataDir: string
  /** Folders for projects within the data folder: the demo's. */
  own?: string[]
  workerFile: string | null
  enabled(): boolean
  changed(chatId: string, requests: UndoRequest[]): void
  /** The first line of what this row of the chat asked for; '' once it is gone. */
  titleOf(chatId: string, row: string): string
  /** What a task was called; '' when it is gone. */
  taskOf?(chatId: string, task: string): string
  /** What happened since then that no copy of files can take back, in a person's words. */
  outside?(chatId: string, since: number): string[]
  /** The drive has no room for copies: a request goes on without a way back, and the line says so. */
  full?(): boolean
  /** One writer at a time in a project's folder: runs `work` when it is this one's turn (src/main/folder-line.ts). */
  turn?<T>(chat: { id: string; cwd: string }, about: { task: string; agent: string }, work: () => Promise<T>): Promise<T>
  log?(line: string): void
  /** Only for checks. */
  quietMs?: number
}

/** What the chat's record says about the request, gathered when it closes. */
export type Gather = (since: number) => Omit<Closing, 'chatId'>

interface Track { reqId: string; root: string; startedAt: number; closed: boolean; timer?: ReturnType<typeof setTimeout>; gather?: Gather }
interface Note { row?: string; task?: string; to?: true; files: string[]; back: boolean; left: string[] | null }

export class Undo {
  private tracked = new Map<string, Track>()
  private worker: Worker | null = null
  private inline: Engine | null = null
  private chain: Promise<unknown> = Promise.resolve()
  private waits = new Map<number, (a: FromUndo) => void>()
  private next = 1
  private falls = 0
  private notes: Record<string, Note[]>
  private stopped = false
  private steps = new Steps()
  /** What was seen of each step of the request under way or last closed, by chat and step. */
  private saw = new Map<string, Map<string, Evidence>>()

  constructor(private host: UndoHost) {
    this.notes = this.readNotes()
    void this.resume()
  }

  private get dir(): string {
    return path.join(this.host.dataDir, 'undo')
  }

  private start(): Worker | null {
    if (!this.host.workerFile || this.falls >= 3) return null
    let w: Worker
    try {
      w = new Worker(this.host.workerFile, { workerData: { dir: this.dir, data: this.host.dataDir, own: this.host.own }, resourceLimits: { maxOldGenerationSizeMb: 1024 } })
    } catch (e) {
      this.falls = 3
      this.host.log?.(`The way back could not start its thread: ${(e as Error).message}`)
      return null
    }
    w.unref()
    w.on('message', (a: FromUndo) => {
      this.waits.get(a.id)?.(a)
      this.waits.delete(a.id)
    })
    const gone = (): void => {
      if (this.worker !== w) return
      this.worker = null
      this.falls++
      for (const done of this.waits.values()) done({ id: 0, ok: false, error: 'The thread stopped.' })
      this.waits.clear()
    }
    w.on('error', gone)
    w.on('exit', gone)
    return w
  }

  /** A step of an agent begins, or its words are known better. The files it names are looked at before it touches them. */
  stepBegins(chatId: string, id: string, cwd: string, name: string | undefined, input: unknown): void {
    if (this.tracked.has(chatId)) this.steps.begin(id, cwd, name, input)
  }

  stepEnds(chatId: string, id: string): void {
    const seen = this.steps.end(id)
    if (!seen || !this.tracked.has(chatId)) return
    let of = this.saw.get(chatId)
    if (!of) this.saw.set(chatId, (of = new Map()))
    of.set(id, seen)
  }

  seen(chatId: string, id: string): Evidence | undefined {
    return this.saw.get(chatId)?.get(id)
  }

  /** At the start of the app: a put-back cut off is finished, copies kept long enough go, and all of them when it is off. */
  async begin(): Promise<void> {
    if (!fs.existsSync(this.dir)) return
    if (this.host.enabled()) await this.call('sweep').catch(() => {})
    else await this.off()
  }

  /** Switched off: every copy goes, at once. */
  async off(): Promise<void> {
    for (const t of this.tracked.values()) clearTimeout(t.timer)
    this.tracked.clear()
    this.saw.clear()
    if (!fs.existsSync(this.dir)) return
    const chats = await this.call<string[]>('wipe').catch(() => [])
    for (const id of chats) this.host.changed(id, [])
  }

  /** The copies, for the one budget of everything the app keeps. The oldest moments go first, and the line of their chat says so. */
  keeper(): Keeper {
    return {
      id: 'undo', what: 'copies for going back',
      list: async () => (fs.existsSync(this.dir) ? (await this.call<Held[]>('held')).map((h) => ({ ...h, at: this.dir })) : []),
      drop: async (key) => {
        const { ok, chatId } = await this.call<ReturnType<Engine['shed']>>('shed', key)
        if (ok && chatId) void this.list(chatId).then((list) => this.host.changed(chatId, list), () => {})
        return ok
      },
    }
  }

  /** A put-back that was cut off is finished first: at the start, and when its folder is there again. */
  private resume(): Promise<void> | undefined {
    return ['journal.json', 'waiting.json'].some((x) => fs.existsSync(path.join(this.dir, x))) ? this.finish() : undefined
  }

  /** One job, after those asked before it. */
  private call<T>(op: string, ...args: unknown[]): Promise<T> {
    const run = async (): Promise<T> => {
      if (this.stopped) throw new Error('Ensemble is closing.')
      const w = (this.worker ??= this.start())
      if (!w) {
        const engine = (this.inline ??= new Engine({ dir: this.dir, data: this.host.dataDir, own: this.host.own }))
        return (await engine.run(op, args)) as T
      }
      const id = this.next++
      const a = await new Promise<FromUndo>((done) => {
        this.waits.set(id, done)
        w.postMessage({ id, op, args } satisfies ToUndo)
      })
      if (!a.ok) throw new Error(a.error)
      return a.result as T
    }
    const result = this.chain.then(run)
    this.chain = result.catch((e) => this.host.log?.(`The way back: ${(e as Error).message}`))
    return result
  }

  /** A turn is about to start. `fresh`: it starts a new request; else it carries on the last one. Never waited for. */
  starting(chat: { id: string; cwd: string }, about: { row?: string; fresh: boolean; gather: Gather }): void {
    if (!this.host.enabled()) return
    let t = this.tracked.get(chat.id)
    if (t) clearTimeout(t.timer)
    if (t && !about.fresh && t.root === chat.cwd) {
      t.gather = about.gather
      if (!t.closed) return
      t.closed = false
    } else {
      if (t && !t.closed) this.close(chat.id, t)
      this.saw.delete(chat.id)
      t = { reqId: `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, root: chat.cwd, startedAt: Date.now(), closed: false, gather: about.gather }
      this.tracked.set(chat.id, t)
    }
    const opening: Opening = { chatId: chat.id, reqId: t.reqId, root: chat.cwd, row: about.row, at: t.startedAt, carry: !about.fresh, full: this.host.full?.() }
    void this.resume()
    this.afterJoin(chat.id, () => void this.call('open', opening).catch(() => {}))
  }

  /**
   * Work that is coming in with nobody at work has a record of its own. A request that begins in the middle of that is
   * looked at right after it: both at once, and what came in would count as neither.
   */
  private joins = new Map<string, Promise<void>>()
  private afterJoin(chatId: string, then: () => void): void {
    const join = this.joins.get(chatId)
    if (join) void join.then(then)
    else then()
  }

  /** A turn ended. When the chat has stayed quiet for a moment, the request is closed. */
  turnOver(chatId: string, quiet: () => boolean): void {
    const t = this.tracked.get(chatId)
    if (!t || t.closed) return
    clearTimeout(t.timer)
    t.timer = setTimeout(() => {
      if (this.tracked.get(chatId) === t && !t.closed && quiet()) this.close(chatId, t)
    }, this.host.quietMs ?? QUIET_MS)
    t.timer.unref?.()
  }

  private close(chatId: string, t: Track): void {
    clearTimeout(t.timer)
    t.closed = true
    const closing: Closing = { chatId, ...t.gather!(t.startedAt) }
    this.afterJoin(chatId, () => void this.call<UndoRequest[]>('close', closing).then((list) => this.host.changed(chatId, this.named(list)), () => {}))
  }

  /** Somebody finished a piece of the work under way: a moment of its own, when the files are not as at the last one. */
  mark(chatId: string, task: string): void {
    const t = this.tracked.get(chatId)
    if (!t || t.closed || !this.host.enabled()) return
    this.afterJoin(chatId, () => void this.call<boolean>('mark', { chatId, reqId: t.reqId, at: Date.now(), task } satisfies Marking).then((news) => {
      if (news) return this.list(chatId).then((list) => this.host.changed(chatId, list))
    }).catch(() => {}))
  }

  /**
   * The app brings work from a copy into the chat's folder: how it was before is kept first, and what came in is known
   * to be that work. `files`: what came in, as full paths; null when nothing did. Never in the way of the work itself.
   * One at a time for each project, with the way back switched off too: look at the folder inside `work`, not before.
   */
  join<T>(chat: { id: string; cwd: string }, about: { task: string; agent: string }, work: () => Promise<T>, files: (result: T) => Promise<string[] | null>): Promise<T> {
    const run = (): Promise<T> => this.joinNow(chat, about, work, files)
    return this.host.turn ? this.host.turn(chat, about, run) : run()
  }

  private async joinNow<T>(chat: { id: string; cwd: string }, about: { task: string; agent: string }, work: () => Promise<T>, files: (result: T) => Promise<string[] | null>): Promise<T> {
    if (!this.host.enabled()) return work()
    const start = Date.now()
    // The request before it is over: what it changed is written down before anything else changes.
    const t = this.tracked.get(chat.id)
    const alone = !t || t.closed
    let over = (): void => {}
    if (alone) this.joins.set(chat.id, new Promise<void>((done) => { over = () => { this.joins.delete(chat.id); done() } }))
    await this.call('joining', { chatId: chat.id, root: chat.cwd, at: start, task: about.task, full: this.host.full?.() } satisfies Joining).catch(() => {})
    if (alone && this.tracked.get(chat.id) === t) this.tracked.delete(chat.id)
    let came: string[] | null = null
    try {
      const result = await work()
      came = await files(result).catch(() => null)
      return result
    } finally {
      const list = await this.call<Listed[]>('joined', { chatId: chat.id, ...about, files: came, start, turnIds: [] } satisfies Joined).catch(() => null)
      over()
      if (list && came?.length) this.host.changed(chat.id, this.named(list))
    }
  }

  // ----- the line of moments (src/shared/time.ts) -----

  private titled(chatId: string, m: Pick<RawMoment, 'kind' | 'row' | 'task'>): string {
    if (m.kind === 'start') return 'Before you began'
    if (m.task) return doneWords(this.host.taskOf?.(chatId, m.task) || '') || 'A piece of the work'
    return (m.row && this.host.titleOf(chatId, m.row)) || GONE
  }

  async line(chatId: string): Promise<Timeline> {
    await this.resume()
    const raw = await this.call<ReturnType<Engine['line']>>('line', chatId)
    return { chatId, ...raw, moments: raw.moments.map(({ row, task, ...m }): Moment => ({ ...m, title: this.titled(chatId, { kind: m.kind, row, task }) })) }
  }

  private async momentOf(chatId: string, id: string): Promise<Moment | undefined> {
    return (await this.line(chatId)).moments.find((m) => m.id === id)
  }

  /** Whether what this task brought in since then has its moment. */
  async noted(chatId: string, task: string, since: number): Promise<boolean> {
    if (!fs.existsSync(this.dir)) return false
    return (await this.call<ReturnType<Engine['line']>>('line', chatId)).moments.some((m) => m.task === task && m.at >= since)
  }

  /** What going back there would do, in full. Writes nothing. */
  async plan(chatId: string, id: string): Promise<TimePlan> {
    const m = await this.momentOf(chatId, id)
    const p = await this.call<ReturnType<Engine['plan']>>('plan', chatId, id)
    return { ...p, title: m?.title || GONE, gaps: p.gaps.map((g) => this.titled(chatId, { kind: g.task ? 'joined' : 'asked', ...g })), outside: p.ok ? this.host.outside?.(chatId, p.at) || [] : [] }
  }

  /** `agents`: who has taken part in the chat and must hear of it. */
  async go(chatId: string, id: string, maybe: boolean, agents: string[]): Promise<TimeResult> {
    await this.resume()
    const open = this.tracked.get(chatId)
    if (open && !open.closed) this.close(chatId, open)
    const result = await this.call<TimeResult>('go', chatId, id, maybe)
    if (result.ok && result.done.length) {
      const t = this.tracked.get(chatId)
      if (t) clearTimeout(t.timer)
      this.tracked.delete(chatId)
      this.saw.delete(chatId)
      this.tell(chatId, { ...(await this.where(chatId, id)), files: result.done, back: false }, agents)
      this.host.changed(chatId, await this.list(chatId))
    }
    return result
  }

  /** What a moment is remembered by in a note: which row or task it was, never its words. */
  private async where(chatId: string, id: string): Promise<Pick<Note, 'row' | 'task' | 'to'>> {
    const m = (await this.call<ReturnType<Engine['line']>>('line', chatId)).moments.find((x) => x.id === id)
    return { to: true, ...(m?.row ? { row: m.row } : {}), ...(m?.task ? { task: m.task } : {}) }
  }

  private reads?: Store
  /**
   * The chat's files as they were at a moment, for showing them: by their names in lower case, only those that were
   * otherwise. Read here and not in the thread, which may be busy with a large folder: a look back is there at once.
   */
  then(chatId: string, id: string): { root: string; files: Map<string, { path: string; id: string | null; kept: boolean }> } | null {
    const store = (this.reads ??= new Store(this.dir))
    const recs = store.read<(Parameters<typeof wayTo>[0][number] & { root: string })[]>(`chats/${chatId.replace(/[^\w.-]/g, '_')}.json`, [])
    const way = wayTo(recs, id)
    if (!way) return null
    return { root: recs.at(-1)!.root, files: new Map(way.files.map((f) => [f.path.toLowerCase(), { path: f.path, id: f.to, kept: !f.notKept }])) }
  }

  /** How the last request of a chat left the files it changed, for seeing later what the person made of them (by-hand.ts). */
  leftBy(chatId: string): { rec: string; root: string; since: number; files: { path: string; id: string; size: number }[]; gone: string[] } | null {
    const store = (this.reads ??= new Store(this.dir))
    const rec = store.read<{ id: string; root: string; startedAt: number; endedAt: number; files: RecFile[] }[]>(`chats/${chatId.replace(/[^\w.-]/g, '_')}.json`, []).at(-1)
    if (!rec) return null
    // What changed while nobody was at work, or by nothing the team did, may be the person's own.
    const ours = rec.files.filter((f) => f.a && !f.unsure && !f.notKept && f.doubt !== 'between' && f.doubt !== 'other')
    return { rec: `${rec.id}:${rec.endedAt}`, root: rec.root, since: rec.startedAt, files: ours.map((f) => ({ path: f.path, id: f.a!.id, size: f.a!.size })), gone: rec.files.filter((f) => !ours.includes(f)).map((f) => f.path) }
  }

  /** How the folder was at every moment kept and before the request under way, for trying out which change broke something (src/main/culprit). */
  states(chatId: string): Kept | null {
    const store = (this.reads ??= new Store(this.dir))
    const name = chatId.replace(/[^\w.-]/g, '_')
    const recs = store.read<(LineRec & { root: string })[]>(`chats/${name}.json`, [])
    const open = store.read<{ reqId: string; root: string; row?: string; startedAt: number; closed?: boolean; picture?: Picture } | null>(`chats/${name}.before.json`, null)
    const under = open?.picture && !open.closed ? open : null
    const root = under?.root ?? recs.at(-1)?.root
    if (!root) return null
    const title = (m: { row?: string; task?: string }): string | undefined => (m.task && this.host.taskOf?.(chatId, m.task)) || (m.row && this.host.titleOf(chatId, m.row)) || undefined
    // A request that goes on after a pause is in the records as it was at the pause, and what was before it is known in full.
    const paused = under && recs.at(-1)?.id === under.reqId ? recs.at(-1)! : undefined
    const past = paused ? recs.slice(0, -1) : recs
    const moments = lineOf(past.filter((r) => r.root === root)).moments.filter((m) => !m.aside && !m.gap).flatMap((m) => {
      const way = wayTo(past, m.id)
      // Something in it was never kept: not a state to put together again.
      return !way || way.files.some((f) => f.notKept) ? [] : [{ at: m.at, title: title(m), files: new Map(way.files.map((f) => [f.path, f.to])), others: past.find((r) => r.id === m.id)?.files.filter((f) => f.doubt === 'other' || f.doubt === 'between').map((f) => f.path) }]
    })
    return {
      root, moments, bytes: (id) => store.get(id),
      ...(under ? { open: { at: under.startedAt, title: title(under), files: under.picture!.files, skipped: Object.keys(under.picture!.skipped) } } : {}),
      ...(paused && !paused.why && !paused.files.some((f) => f.notKept) ? { pause: { at: paused.endedAt, title: title(under!), files: new Map(paused.files.map((f) => [f.path, f.a?.id ?? null])) } } : {}),
    }
  }

  bytes(id: string): Buffer | null {
    return (this.reads ??= new Store(this.dir)).get(id)
  }

  /** Whether something is still being worked out for this chat. */
  settled(): Promise<unknown> {
    return this.chain
  }

  /** Requests under the words that asked for them, read from the chat: no copy of them is kept with the files. */
  private named(list: Listed[]): UndoRequest[] {
    return list.map(({ row, ...r }) => ({ ...r, title: (row && this.host.titleOf(r.chatId, row)) || GONE }))
  }

  async list(chatId: string): Promise<UndoRequest[]> {
    return this.named(await this.call<Listed[]>('list', chatId))
  }

  /** Words of this chat changed: its requests are named anew where they are shown. */
  renamed(chatId: string): void {
    if (fs.existsSync(this.dir)) void this.list(chatId).then((list) => this.host.changed(chatId, list), () => {})
  }

  async preview(chatId: string, reqId: string): Promise<UndoPreview> {
    await this.resume()
    const p = await this.call<UndoPreview>('preview', chatId, reqId)
    return p.request ? { ...p, request: this.named([p.request])[0] } : p
  }

  diff(chatId: string, reqId: string, file: string): Promise<UndoDiff> {
    return this.call('diff', chatId, reqId, file)
  }

  /** `agents`: who has taken part in the chat and must hear of it. */
  async apply(chatId: string, reqId: string, paths: string[] | null, kind: 'undo' | 'redo', agents: string[]): Promise<UndoResult> {
    await this.resume()
    // A reply that has just ended is closed first, so what it changed keeps its own way back.
    const open = this.tracked.get(chatId)
    if (open && !open.closed) this.close(chatId, open)
    const result = await this.call<UndoResult>('apply', chatId, reqId, paths, kind)
    if (result.ok && result.done.length) {
      // The request is over: whatever comes next is a new one.
      const t = this.tracked.get(chatId)
      if (t) clearTimeout(t.timer)
      this.tracked.delete(chatId)
      this.saw.delete(chatId)
      const list = await this.call<Listed[]>('list', chatId)
      this.tell(chatId, { row: list.find((r) => r.id === reqId)?.row, files: result.done, back: kind === 'redo' }, agents)
      this.host.changed(chatId, this.named(list))
    }
    return result
  }

  private async finish(): Promise<void> {
    const done = await this.call<{ chatId: string; row?: string; files: string[]; back: boolean; to?: string; more?: true } | null>('finish').catch(() => null)
    if (!done) return
    this.tell(done.chatId, { ...(done.to ? await this.where(done.chatId, done.to) : { row: done.row }), files: done.files, back: done.back }, null)
    this.host.changed(done.chatId, await this.list(done.chatId))
    if (done.more) await this.finish()
  }

  private readNotes(): Record<string, Note[]> {
    try { return JSON.parse(fs.readFileSync(path.join(this.host.dataDir, 'undo-notes.json'), 'utf8')) as Record<string, Note[]> } catch { return {} }
  }

  private saveNotes(): void {
    try { fs.writeFileSync(path.join(this.host.dataDir, 'undo-notes.json'), JSON.stringify(this.notes)) } catch { /* said again is better than not at all */ }
  }

  private tell(chatId: string, what: Omit<Note, 'left'>, agents: string[] | null): void {
    if (agents && !agents.length) return
    ;(this.notes[chatId] ||= []).push({ ...what, left: agents })
    this.saveNotes()
  }

  /** What this agent has to hear before its next message, once. */
  note(chatId: string, agentId: string): string {
    const list = this.notes[chatId]
    if (!list) return ''
    const said: string[] = []
    const rest = list.filter((n) => {
      if (n.left && !n.left.includes(agentId)) return true
      const named = (n.task && doneWords(this.host.taskOf?.(chatId, n.task) || '')) || (n.row && this.host.titleOf(chatId, n.row)) || ''
      said.push(n.to ? wentBackNote(named, n.files) : undoneNote(named, n.files, n.back))
      if (!n.left) return false
      n.left = n.left.filter((a) => a !== agentId)
      return n.left.length > 0
    })
    if (!said.length) return ''
    if (rest.length) this.notes[chatId] = rest
    else delete this.notes[chatId]
    this.saveNotes()
    return said.join('\n')
  }

  forget(chatId: string): void {
    const t = this.tracked.get(chatId)
    if (t) clearTimeout(t.timer)
    this.tracked.delete(chatId)
    this.saw.delete(chatId)
    if (this.notes[chatId]) {
      delete this.notes[chatId]
      this.saveNotes()
    }
    void this.call('forget', chatId).catch(() => {})
  }

  dispose(): void {
    this.stopped = true
    for (const t of this.tracked.values()) clearTimeout(t.timer)
    // Git is stopped; a copy being written is finished or left as a stray file that the next sweep removes.
    this.worker?.postMessage('stop')
    void this.worker?.terminate()
    this.worker = null
  }
}
