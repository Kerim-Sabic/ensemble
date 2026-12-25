// The way back as the app uses it: told when a request starts and when its chat falls quiet, asked what can be put
// back. Nothing that sends a message waits for it. The work is in a thread of its own (worker.ts).
import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import { GONE, undoneNote, type UndoDiff, type UndoPreview, type UndoRequest, type UndoResult } from '@shared/undo'
import { type Closing, Engine, type Listed, type Opening } from './engine'
import { type Evidence, Steps } from './steps'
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
  workerFile: string | null
  enabled(): boolean
  changed(chatId: string, requests: UndoRequest[]): void
  /** The first line of what this row of the chat asked for; '' once it is gone. */
  titleOf(chatId: string, row: string): string
  log?(line: string): void
  /** Only for checks. */
  quietMs?: number
}

/** What the chat's record says about the request, gathered when it closes. */
export type Gather = (since: number) => Omit<Closing, 'chatId'>

interface Track { reqId: string; root: string; startedAt: number; closed: boolean; timer?: ReturnType<typeof setTimeout>; gather?: Gather }
interface Note { row?: string; files: string[]; back: boolean; left: string[] | null }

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
    if (fs.existsSync(path.join(this.dir, 'journal.json'))) void this.finish()
  }

  private get dir(): string {
    return path.join(this.host.dataDir, 'undo')
  }

  private start(): Worker | null {
    if (!this.host.workerFile || this.falls >= 3) return null
    let w: Worker
    try {
      w = new Worker(this.host.workerFile, { workerData: { dir: this.dir, data: this.host.dataDir }, resourceLimits: { maxOldGenerationSizeMb: 1024 } })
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

  /** One job, after those asked before it. */
  private call<T>(op: string, ...args: unknown[]): Promise<T> {
    const run = async (): Promise<T> => {
      if (this.stopped) throw new Error('Ensemble is closing.')
      const w = (this.worker ??= this.start())
      if (!w) {
        const engine = (this.inline ??= new Engine({ dir: this.dir, data: this.host.dataDir }))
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
    const opening: Opening = { chatId: chat.id, reqId: t.reqId, root: chat.cwd, row: about.row, at: t.startedAt, carry: !about.fresh }
    void this.call('open', opening).catch(() => {})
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
    void this.call<UndoRequest[]>('close', closing).then((list) => this.host.changed(chatId, this.named(list)), () => {})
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
    const p = await this.call<UndoPreview>('preview', chatId, reqId)
    return p.request ? { ...p, request: this.named([p.request])[0] } : p
  }

  diff(chatId: string, reqId: string, file: string): Promise<UndoDiff> {
    return this.call('diff', chatId, reqId, file)
  }

  /** `agents`: who has taken part in the chat and must hear of it. */
  async apply(chatId: string, reqId: string, paths: string[] | null, kind: 'undo' | 'redo', agents: string[]): Promise<UndoResult> {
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
    const done = await this.call<{ chatId: string; row?: string; files: string[]; back: boolean } | null>('finish').catch(() => null)
    if (!done) return
    this.tell(done.chatId, { row: done.row, files: done.files, back: done.back }, null)
    this.host.changed(done.chatId, await this.list(done.chatId))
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
      said.push(undoneNote((n.row && this.host.titleOf(chatId, n.row)) || '', n.files, n.back))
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
