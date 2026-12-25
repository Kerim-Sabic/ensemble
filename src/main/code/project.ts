// One project folder, known: its index kept up with the disk, its history, and a copy in the app's data folder so the
// next start need not read everything again. Lives in the worker.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { deserialize, serialize } from 'node:v8'
import type { ProjectMapState } from '../../shared/code-map'
import { clean, head, history, Inside, list, MANY, type Stamp } from './disk'
import { about, answer } from './find'
import { pack, type Pack } from './pack'
import { CodeIndex, type Commit } from './rank'
import { scan, type Facts } from './scan'
import { fits, madeByMachine, wanted } from './skip'
import { Lexicon } from './words'

/** Raise it when what a scan keeps changes: an older copy is then read as none. */
const KEPT = 3
const COMMITS = 1500
/** Looked at this short a while ago: that is good enough for the next question. */
const FRESH_MS = 1500

interface Kept { v: number; root: string; head: string | null; commits: Commit[]; words: string; files: { p: string; s: number; t: number; f: Facts | null }[] }

const breathe = (): Promise<void> => new Promise((done) => setImmediate(done))
const EMPTY = (lang: string): Facts => ({ lang, lines: 0, syms: [], imports: [], post: new Int32Array(0), len: [0, 0, 0, 0] })

export class Project {
  private index = new CodeIndex()
  /** What each file was like when it was read. A file left out on purpose is here too, so it is not read again. */
  private stamps = new Map<string, Stamp>()
  private commits: Commit[] = []
  private head: string | null = null
  private inside: Inside
  private looked = 0
  private looking: Promise<void> | null = null
  private learning: Promise<void> | null = null
  private saving: NodeJS.Timeout | undefined
  private state: ProjectMapState
  private loaded = false
  private closed = false
  used = Date.now()

  constructor(readonly root: string, private dir: string, private tell: (s: ProjectMapState) => void) {
    this.inside = new Inside(root)
    this.state = { root, state: 'reading', files: 0, at: 0, ms: 0 }
  }

  get file(): string {
    const id = createHash('sha256').update(process.platform === 'win32' ? this.root.toLowerCase() : this.root).digest('hex').slice(0, 24)
    return path.join(this.dir, `${id}.map`)
  }

  /** Whether a question can be answered at all, if only from an older look. */
  get ready(): boolean {
    return this.index.size > 0
  }

  now(): ProjectMapState {
    return this.state
  }

  /** Brings the index up to the disk. Several askers share one look. */
  look(force = false): Promise<void> {
    if (!force && Date.now() - this.looked < FRESH_MS) return Promise.resolve()
    return (this.looking ??= this.lookNow().catch(() => undefined).finally(() => { this.looking = null }))
  }

  private async lookNow(): Promise<void> {
    const start = performance.now()
    if (!this.loaded) { this.loaded = true; this.load() }
    const found = await list(this.root)
    if (this.closed) return
    if (!found || !found.files.length) { this.say('none', start); this.looked = Date.now(); return }
    const many = found.files.length > MANY
    // A very large project: every name, and the contents only of what changed lately.
    const near = many ? new Set(this.commits.slice(0, 300).flatMap((c) => c.files).slice(0, 1500)) : null
    const listed = new Set(found.files)
    let changed = 0
    for (const p of this.stamps.keys()) if (!listed.has(p)) { this.stamps.delete(p); this.index.remove(p); changed++ }
    this.inside = new Inside(this.root)
    let since = performance.now()
    for (const p of found.files) {
      if (near && !near.has(p)) {
        if (!this.index.has(p)) { this.index.put(p, EMPTY('text')); changed++ }
        continue
      }
      if (this.take(p)) changed++
      // Others may be waiting for an answer from what is known already.
      if (performance.now() - since > 40) { await breathe(); since = performance.now(); if (this.closed) return }
    }
    this.looked = Date.now()
    this.say(many ? 'paths' : 'ready', start)
    if (changed) this.keep()
    this.learning ??= this.learn().catch(() => undefined).finally(() => { this.learning = null })
  }

  /** Reads one file if it is new or has changed. True when the index moved. */
  private take(p: string): boolean {
    const st = this.inside.look(p)
    if (!st) { const had = this.stamps.delete(p); if (this.index.has(p)) this.index.remove(p); return had }
    const old = this.stamps.get(p)
    if (old && old.size === st.size && old.time === st.time) return false
    this.stamps.set(p, st)
    const text = fits(p, st.size) ? this.inside.text(p, st) : null
    if (text === null || madeByMachine(p, text)) this.index.remove(p)
    else this.index.put(p, scan(p, text, this.index.lex))
    return true
  }

  /** Files an agent has just written. */
  touched(files: string[]): void {
    if (!this.ready) return
    let changed = false
    for (const f of files.slice(0, 500)) {
      const p = f.replace(/\\/g, '/')
      if (clean(p) && (this.stamps.has(p) || wanted(p, false)) && this.take(p)) changed = true
    }
    if (changed) this.keep()
  }

  /** What changed together, and in what words. It comes after the first answers: they do not wait for it. */
  private async learn(): Promise<void> {
    const now = await head(this.root)
    if (!now || now === this.head || this.closed) return
    let commits = this.head && this.commits.length ? await history(this.root, this.head, COMMITS) : null
    if (commits) commits = [...commits, ...this.commits].slice(0, COMMITS)
    else commits = await history(this.root, null, COMMITS)
    if (!commits || this.closed) return
    this.head = now
    this.commits = commits
    this.index.setHistory(commits)
    this.keep()
  }

  /** Until the history is in, for a check or a bench that wants everything. */
  async settled(): Promise<void> {
    await this.look(true)
    await this.learning
  }

  pack(text: string, opts: { budget?: number; checks?: string; within?: string }): Pack | null {
    this.used = Date.now()
    return this.ready ? pack(this.index, this.index.ask(text, { places: 8, near: 6 }), opts) : null
  }

  find(question: string, what: string, budget: number): string {
    this.used = Date.now()
    if (!this.ready) return this.state.state === 'none' ? 'There is no source code in this folder that find_code can read. Use your own search.' : 'The first look at this folder is still under way. Search yourself for now, and try find_code again in a few seconds.'
    const text = (p: string): string | null => (wanted(p) ? this.inside.text(p) : null)
    const out = [what ? about(this.index, text, what, question ? budget / 2 : budget) : '', question ? answer(this.index, text, question, what ? budget / 2 : budget) : ''].filter(Boolean).join('\n\n')
    return out || 'Give a question, or a file or name in "about".'
  }

  private say(state: ProjectMapState['state'], start: number): void {
    this.state = { root: this.root, state, files: this.index.size, at: Date.now(), ms: Math.round(performance.now() - start) }
    this.tell(this.state)
  }

  private load(): void {
    try {
      const k = deserialize(fs.readFileSync(this.file)) as Kept
      if (k?.v !== KEPT || k.root !== this.root || typeof k.words !== 'string' || !Array.isArray(k.files) || !Array.isArray(k.commits)) return
      const lex = new Lexicon(k.words ? k.words.split('\n') : [])
      const index = new CodeIndex(lex)
      const stamps = new Map<string, Stamp>()
      for (const { p, s, t, f } of k.files) {
        if (!clean(p)) return
        stamps.set(p, { size: s, time: t })
        if (f) index.put(p, f)
      }
      index.setHistory(k.commits)
      this.index = index
      this.stamps = stamps
      this.commits = k.commits
      this.head = k.head
    } catch { /* none yet, or not one of ours: everything is read again */ }
  }

  private keep(): void {
    clearTimeout(this.saving)
    this.saving = setTimeout(() => this.save(), 3000)
    this.saving.unref()
  }

  save(): void {
    clearTimeout(this.saving)
    this.saving = undefined
    if (!this.ready) return
    const temp = `${this.file}.${process.pid}.tmp`
    try {
      const files = [...this.stamps].map(([p, { size, time }]) => ({ p, s: size, t: time, f: this.index.facts(p) || null }))
      const kept: Kept = { v: KEPT, root: this.root, head: this.head, commits: this.commits, words: this.index.lex.words.join('\n'), files }
      fs.mkdirSync(this.dir, { recursive: true })
      fs.writeFileSync(temp, serialize(kept))
      fs.renameSync(temp, this.file)
    } catch { try { fs.rmSync(temp, { force: true }) } catch { /* the next one */ } }
  }

  close(): void {
    if (this.saving) this.save()
    this.closed = true
  }
}

/** Copies of folders not looked at for a month, and all but the newest few. */
export function prune(dir: string, most = 16, days = 30): void {
  try {
    const all = fs.readdirSync(dir).filter((f) => /^[0-9a-f]{24}\.map(?:\.\d+\.tmp)?$/.test(f)).map((f) => ({ f: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t)
    for (const [i, x] of all.entries()) if (i >= most || Date.now() - x.t > days * 86_400_000 || (x.f.endsWith('.tmp') && Date.now() - x.t > 3_600_000)) fs.rmSync(x.f, { force: true })
  } catch { /* no folder yet */ }
}
