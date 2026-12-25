// The way back, one job at a time: open a request (picture before), close it (picture after, what changed), show it,
// put files back, bring them back again, and forget. Runs in its own thread (worker.ts); the checks run it in place.
import fs from 'node:fs'
import path from 'node:path'
import { undoneNote, type UndoDiff, type UndoFile, type UndoPreview, type UndoRequest, type UndoResult, type UndoState } from '@shared/undo'
import { apply, type Applied, type Journal, JOURNAL, now, type Step } from './apply'
import { changes, type RecFile, type Work } from './record'
import { Store, type Hook } from './store'
import { AFTER_BUDGET_MS, folderName, NoWayBack, type Picture, READING, take, TooSlow } from './take'

/** Copies and records are thrown away after this long unused, or when they grow past this much. */
export const KEEP_MS = 14 * 86400e3
export const CAP_BYTES = 1024 * 1024 * 1024
/** Once a folder took too long, its copies are filled in behind, so the next request has a way back. */
const WARM_MS = 45_000
const SHOWN = 400_000

interface Rec {
  id: string
  chatId: string
  root: string
  title: string
  startedAt: number
  endedAt: number
  turnId?: string
  turnIds: string[]
  files: RecFile[]
  /** Why there is no way back for it. */
  why?: string
  undone?: { at: number; paths: string[] }
  /** When files were last taken back or brought back: it is kept from then on. */
  touched?: number
  /** The chat's folder itself was gone when the request ended. */
  rootGone?: true
}

/** A request under way, or the last one closed: how the folder was before it. */
interface Open { reqId: string; root: string; title: string; startedAt: number; picture?: Picture; why?: string; between: string[]; closed?: boolean; blind?: boolean; left?: Record<string, string> }
/** `left` of Open: how it left each file it changed, by its bytes' name ('' for none), so that what changes before it is carried on is known. */

export interface Opening { chatId: string; reqId: string; root: string; title: string; at: number; carry: boolean }
export interface Closing { chatId: string; work: Work[]; others: string[]; shared: boolean; turnId?: string; turnIds: string[] }

export interface EngineOptions { dir: string; data: string; home?: string; budget?: number; cap?: number; hook?: Hook }

const safe = (id: string): string => id.replace(/[^\w.-]/g, '_')
const recName = (chatId: string): string => `chats/${safe(chatId)}.json`
const openName = (chatId: string): string => `chats/${safe(chatId)}.before.json`

/** Whether a file is as one side of the record says. Null side: not there, or a folder of the request's own stands in its place. */
function stands(rec: Rec, f: RecFile, side: 'a' | 'b'): boolean {
  const want = f[side]
  const at = now(rec.root, f.path)
  if (want) return at.kind === 'file' && at.id === want.id
  if (at.kind === 'folder') return rec.files.some((o) => o.path.startsWith(`${f.path}/`) && !!o[side])
  return at.kind === 'absent' || at.kind === 'case'
}

const summary = (r: Rec): UndoRequest => ({
  id: r.id, chatId: r.chatId, title: r.title, startedAt: r.startedAt, endedAt: r.endedAt, turnId: r.turnId, turnIds: r.turnIds,
  ...(r.why ? { why: r.why } : {}), files: r.files.length, names: r.files.slice(0, 200).map((f) => f.path), state: r.undone?.paths.length ? 'undone' : 'done', ...(r.undone?.paths.length ? { undone: r.undone.paths.length } : {}),
  rest: r.files.filter((f) => !f.unsure && !f.notKept && !r.undone?.paths.includes(f.path)).length,
})
const lastUse = (r: Rec): number => Math.max(r.endedAt, r.touched || 0)
const STRAYS = 'strays.json'
const FULL = 'The disk is full. Nothing was changed.'
const isFull = (e: unknown): boolean => ['ENOSPC', 'EDQUOT'].includes((e as NodeJS.ErrnoException).code || '')
/** What a picture says of a file: its bytes, or that it is there and not kept. */
const marks = (p: Picture): Record<string, string> => ({
  ...Object.fromEntries(Object.entries(p.files).map(([f, e]) => [f, e.id])), ...Object.fromEntries(Object.entries(p.skipped).map(([f, s]) => [f, `${s.size}:${s.mtime}`])),
})

/** Takes forgotten words out of a title or a note, also where a long title was cut off in the middle of them. */
export function forgotten(text: string, gone: string[]): string {
  let out = text
  // A title is kept without the marks of its Markdown.
  for (const g of new Set(gone.flatMap((w) => [w, w.replace(/[*`#]/g, '')]).filter((w) => w.length >= 6))) {
    out = out.split(g).join('(forgotten)')
    if (!out.endsWith('…')) continue
    const end = out.slice(0, -1).trimEnd()
    for (let n = Math.min(g.length, end.length); n >= 6; n--) if (end.endsWith(g.slice(0, n).trimEnd()) && g.slice(0, n).trimEnd().length >= 6) { out = `${end.slice(0, -g.slice(0, n).trimEnd().length)}(forgotten)…`; break }
  }
  return out
}

export class Engine {
  readonly store: Store
  private swept = 0
  private busy = 0
  private resume: (() => void)[] = []
  /** The large folders being read for the first time, behind everything else. */
  private warming = new Map<string, Promise<void>>()
  private sweepLater = false
  private wiped = 0

  constructor(private opts: EngineOptions) {
    this.store = new Store(opts.dir, opts.hook)
  }

  /** One job from outside. The background reading stands still meanwhile. */
  async run(op: string, args: unknown[]): Promise<unknown> {
    this.busy++
    try {
      return await (this as unknown as Record<string, (...a: unknown[]) => unknown>)[op].apply(this, args)
    } finally {
      if (!--this.busy) for (const go of this.resume.splice(0)) go()
    }
  }

  private async breathe(epoch: number): Promise<void> {
    // Lets a job that has just been asked for in.
    await new Promise<void>((go) => setImmediate(go))
    while (this.busy) await new Promise<void>((go) => this.resume.push(go))
    if (this.wiped !== epoch) throw new NoWayBack('Not wanted any more.')
  }

  /** Reads a large folder once, a little at a time, so its next request has a way back. */
  private warm(root: string): void {
    if (this.warming.has(root)) return
    const epoch = this.wiped
    const reading = take(this.store, root, { data: this.opts.data, home: this.opts.home, budget: WARM_MS, breathe: () => this.breathe(epoch) }).then(() => {}, () => {}).then(() => {
      this.warming.delete(root)
      if (this.sweepLater && !this.warming.size) this.sweep()
    })
    this.warming.set(root, reading)
  }

  /** For checks: until nothing is read in the background. */
  async warmed(): Promise<void> {
    await Promise.all(this.warming.values())
  }

  private recs(chatId: string): Rec[] {
    return this.store.read<Rec[]>(recName(chatId), [])
  }

  private save(chatId: string, recs: Rec[]): void {
    if (recs.length) this.store.write(recName(chatId), recs)
    else this.store.drop(recName(chatId))
  }

  list(chatId: string): UndoRequest[] {
    return this.recs(chatId).filter((r) => r.files.length || r.why).map(summary).sort((a, b) => b.startedAt - a.startedAt)
  }

  private picture(root: string, since?: number, also?: string[], budget = this.opts.budget): Promise<Picture> {
    return take(this.store, root, { since, also, data: this.opts.data, home: this.opts.home, budget })
  }

  /** How the folder is after a request. One that removed the folder itself left nothing in it. */
  private async afterwards(open: Open): Promise<Picture> {
    if (!fs.existsSync(open.root)) return { root: open.root, git: false, at: Date.now(), files: {}, skipped: {}, gone: [] }
    return this.picture(open.root, undefined, Object.keys(open.picture!.files), this.opts.budget ?? AFTER_BUDGET_MS)
  }

  async open(o: Opening): Promise<void> {
    let warm = false
    const prior = this.store.read<Open | null>(openName(o.chatId), null)
    if (o.carry && prior && prior.root === o.root) {
      // The same request goes on. What is not as it left it changed while nobody was at work: that is not the team's.
      if (!prior.picture) return
      const known: Record<string, string | undefined> = { ...marks(prior.picture), ...prior.left }
      let between: string[]
      try {
        const at = marks(await this.picture(o.root, o.at, Object.keys(prior.picture.files)))
        between = [...new Set([...Object.keys(known), ...Object.keys(at)])].filter((f) => (known[f] || undefined) !== at[f])
      } catch (e) {
        if (!(e instanceof NoWayBack)) throw e
        // It could not be looked at, so nothing that changed from here on is surely the team's.
        this.store.write(openName(o.chatId), { ...prior, closed: false, blind: true })
        return
      }
      this.store.write(openName(o.chatId), { ...prior, closed: false, between: [...new Set([...prior.between, ...between])] })
      return
    }
    // The app closed before the last one was over: what it changed is listed, with nobody named for it.
    if (prior?.picture && !prior.closed && !this.recs(o.chatId).some((r) => r.id === prior.reqId)) {
      await this.close({ chatId: o.chatId, work: [], others: [], shared: false, turnIds: [] })
    }
    const open: Open = { reqId: o.reqId, root: o.root, title: o.title, startedAt: o.at, between: [] }
    try {
      open.picture = await this.picture(o.root, o.at)
    } catch (e) {
      if (!(e instanceof NoWayBack)) throw e
      open.why = this.warming.has(o.root) ? READING : e.message
      warm = e instanceof TooSlow && e.warm
    }
    this.store.write(openName(o.chatId), open)
    // Read once in the background, so the next request has its way back; not again after it has been read whole.
    if (warm) this.warm(o.root)
  }

  async close(c: Closing): Promise<UndoRequest[]> {
    const open = this.store.read<Open | null>(openName(c.chatId), null)
    if (!open) return this.list(c.chatId)
    const recs = this.recs(c.chatId)
    const at = recs.findIndex((r) => r.id === open.reqId)
    const rec: Rec = { id: open.reqId, chatId: c.chatId, root: open.root, title: open.title, startedAt: open.startedAt, endedAt: Date.now(), turnId: c.turnId, turnIds: c.turnIds, files: [] }
    if (open.picture) {
      try {
        const after = await this.afterwards(open)
        rec.files = changes(this.store, open.root, open.picture, after, open.startedAt, { work: c.work, others: c.others, shared: c.shared, between: open.blind ? [...new Set([...Object.keys(open.picture.files), ...Object.keys(after.files)])] : open.between })
        if (!fs.existsSync(open.root)) rec.rootGone = true
        const [was, is] = [marks(open.picture), marks(after)]
        open.left = Object.fromEntries([...new Set([...Object.keys(was), ...Object.keys(is)])].filter((f) => was[f] !== is[f]).map((f) => [f, is[f] || '']))
      } catch (e) {
        if (!(e instanceof NoWayBack)) throw e
        rec.why = e.message
      }
    } else rec.why = open.why
    // Said only where the record shows the team changing things: a question and an answer need no word about it.
    if (rec.why && !c.work.length) rec.why = undefined
    if (at >= 0) {
      // Carried on after some of it was taken back by hand: what is back stays known as such.
      const [was] = recs.splice(at, 1)
      if (was.touched) rec.touched = was.touched
    }
    if (rec.files.length || rec.why) recs.push(rec)
    this.save(c.chatId, recs)
    this.store.hook('closed')
    this.store.write(openName(c.chatId), { ...open, closed: true })
    if (Date.now() - this.swept > 3600e3) this.sweep()
    return this.list(c.chatId)
  }

  private find(chatId: string, reqId: string): { recs: Rec[]; rec: Rec } | null {
    const recs = this.recs(chatId)
    const rec = recs.find((r) => r.id === reqId)
    return rec ? { recs, rec } : null
  }

  /** Why nothing can be put into the chat's folder: it is not there, and it was not this request that removed it. */
  private missing(rec: Rec): string | null {
    if (fs.existsSync(rec.root) || (rec.rootGone && fs.existsSync(path.dirname(rec.root)))) return null
    return `The folder ${path.basename(rec.root) || rec.root} is not where it was. Put it back in its place, or connect its drive, and try again.`
  }

  preview(chatId: string, reqId: string): UndoPreview {
    const found = this.find(chatId, reqId)
    if (!found) return { ok: false, error: 'The kept copies of this request are gone.', files: [] }
    const { rec } = found
    if (rec.why) return { ok: false, error: rec.why, files: [] }
    const away = this.missing(rec)
    if (away) return { ok: false, error: away, request: summary(rec), files: [] }
    const files = rec.files.map((f): UndoFile => {
      let state: UndoState
      if (f.unsure) state = 'unsure'
      else if (f.notKept) state = 'not-kept'
      else state = stands(rec, f, 'a') ? (f.b && !this.store.has(f.b.id) ? 'not-kept' : 'ready') : stands(rec, f, 'b') ? 'back' : 'changed-since'
      return { path: f.path, kind: f.kind, added: f.added, removed: f.removed, by: f.by, via: f.via, state, ...(f.doubt ? { doubt: f.doubt } : {}), ...(f.notKept === 'locked' ? { locked: true } : {}), ticked: state === 'ready' && !f.doubt }
    })
    return { ok: true, request: summary(rec), files }
  }

  /** Takes back the chosen files of a request, or brings back what was taken. */
  apply(chatId: string, reqId: string, paths: string[] | null, kind: 'undo' | 'redo'): UndoResult {
    this.finish()
    const found = this.find(chatId, reqId)
    if (!found) return { ok: false, error: 'The kept copies of this request are gone.', done: [], left: [] }
    const { rec } = found
    const away = this.missing(rec)
    if (away) return { ok: false, error: away, done: [], left: [] }
    const chosen = new Set(kind === 'redo' ? rec.undone?.paths || [] : paths || [])
    const steps: Step[] = rec.files.filter((f) => chosen.has(f.path) && !f.unsure && !f.notKept).map((f) => {
      const [from, to] = kind === 'undo' ? [f.a, f.b] : [f.b, f.a]
      return { path: f.path, from: from?.id ?? null, to: to?.id ?? null }
    })
    if (!steps.length) return { ok: false, error: kind === 'redo' ? 'There is nothing to bring back.' : 'No file was chosen.', done: [], left: [] }
    const journal: Journal = { op: Date.now().toString(36), chatId, reqId, kind, root: rec.root, since: kind === 'undo' ? rec.startedAt : rec.undone!.at, steps }
    // A file under its new name is not deleted while its old one is neither chosen nor there: it would be nowhere.
    const alone: UndoResult['left'] = []
    journal.steps = steps.filter((s) => {
      const old = s.to === null && kind === 'undo' ? rec.files.find((f) => f.b && !f.a && f.b.id === s.from && f.b.size > 0) : undefined
      if (!old || chosen.has(old.path) || now(rec.root, old.path).kind === 'file') return true
      alone.push({ path: s.path, why: `it is ${path.posix.basename(old.path)} under its new name, and that one is not ticked` })
      return false
    })
    if (!journal.steps.length) return { ok: true, done: [], left: alone }
    try { this.store.write(JOURNAL, journal, true) } catch (e) {
      if (!isFull(e)) throw e
      return { ok: false, error: FULL, done: [], left: [] }
    }
    this.store.hook('journal')
    const result = apply(this.store, journal)
    // What was done is done, whether or not there is room left to note it: the journal stays, and the next start notes it.
    try { this.settle(journal, result) } catch (e) { if (!isFull(e)) throw e }
    return { ok: true, done: result.done, left: [...result.left, ...alone] }
  }

  private settle(journal: Journal, result: Applied): void {
    if (result.stray.length) this.store.write(STRAYS, [...this.store.read<string[]>(STRAYS, []), ...result.stray])
    const found = this.find(journal.chatId, journal.reqId)
    if (found) {
      const { recs, rec } = found
      const was = new Set(rec.undone?.paths || [])
      for (const p of result.done) if (journal.kind === 'undo') was.add(p)
      else was.delete(p)
      rec.undone = was.size ? { at: journal.kind === 'undo' ? Date.now() : rec.undone?.at || Date.now(), paths: [...was] } : undefined
      rec.touched = Date.now()
      this.save(journal.chatId, recs)
    }
    // Taken back: the request is over, and whatever comes next is measured from here.
    this.store.drop(openName(journal.chatId))
    this.store.hook('settled')
    this.store.drop(JOURNAL)
  }

  /** Finishes a put-back the app did not live to finish. Says which chat's, and what was done. */
  finish(): { chatId: string; note: string } | null {
    const strays = this.store.read<string[]>(STRAYS, [])
    if (strays.length) {
      const rest = strays.filter((f) => { try { fs.rmSync(f, { force: true }); return false } catch { return true } })
      rest.length ? this.store.write(STRAYS, rest) : this.store.drop(STRAYS)
    }
    const journal = this.store.read<Journal | null>(JOURNAL, null)
    if (!journal) return null
    const title = this.find(journal.chatId, journal.reqId)?.rec.title || 'an earlier request'
    const result = apply(this.store, journal)
    this.settle(journal, result)
    return result.done.length ? { chatId: journal.chatId, note: undoneNote(title, result.done, journal.kind === 'redo') } : null
  }

  diff(chatId: string, reqId: string, file: string): UndoDiff {
    const f = this.find(chatId, reqId)?.rec.files.find((x) => x.path === file)
    if (!f) return { ok: false, error: 'The kept copies of this request are gone.', before: '', after: '' }
    if (f.notKept || f.unsure) return { ok: false, error: f.unsure ? 'It changed before a copy of how it was could be made.' : 'No copy of this file was kept.', before: '', after: '' }
    const before = f.b ? this.store.get(f.b.id) : Buffer.alloc(0)
    const after = f.a ? this.store.get(f.a.id) : Buffer.alloc(0)
    if (!before || !after) return { ok: false, error: 'The kept copies of this request are gone.', before: '', after: '' }
    const plain = (b: Buffer): boolean => b.length <= SHOWN && !b.subarray(0, 8000).includes(0)
    if (!plain(before) || !plain(after)) return { ok: true, binary: true, before: '', after: '' }
    return { ok: true, before: before.toString('utf8'), after: after.toString('utf8') }
  }

  /** A deleted chat: its records go, and the folder's copies too when no other chat has any of it. */
  /** The person had some words forgotten: they leave the titles kept here too. Says which chats' lists changed. */
  scrub(gone: string[]): string[] {
    const changed: string[] = []
    for (const name of this.store.names('chats').filter((n) => n.endsWith('.json'))) {
      const kept = this.store.read<Rec[] | Open | null>(`chats/${name}`, null)
      const all = Array.isArray(kept) ? kept : kept ? [kept] : []
      const held = all.filter((r) => forgotten(r.title, gone) !== r.title)
      if (!held.length) continue
      for (const r of held) r.title = forgotten(r.title, gone)
      this.store.write(`chats/${name}`, kept, true)
      if (Array.isArray(kept)) changed.push(kept[0].chatId)
    }
    return changed
  }

  forget(chatId: string): void {
    const roots = new Set([...this.recs(chatId).map((r) => r.root), this.store.read<Open | null>(openName(chatId), null)?.root].filter((r): r is string => !!r))
    this.store.drop(recName(chatId))
    this.store.drop(openName(chatId))
    const used = new Set<string>()
    for (const name of this.store.names('chats')) {
      if (name.endsWith('.before.json')) used.add(folderName(this.store.read<Open | null>(`chats/${name}`, null)?.root || '.'))
      else if (name.endsWith('.json')) for (const r of this.store.read<Rec[]>(`chats/${name}`, [])) used.add(folderName(r.root))
    }
    for (const root of roots) if (!used.has(folderName(root))) this.store.drop(folderName(root))
    this.sweep()
  }

  /** The person switched it off: every copy and every record goes. Says which chats had any. */
  wipe(): string[] {
    this.finish()
    const chats = new Set(this.store.names('chats').filter((n) => n.endsWith('.json')).map((n) => n.replace(/(\.before)?\.json$/, '')))
    this.wiped++
    this.sweepLater = false
    this.store.wipe()
    return [...chats]
  }

  sweep(at = Date.now()): void {
    this.finish()
    // A folder half read in the background has copies nothing names yet.
    if (this.warming.size) {
      this.sweepLater = true
      return
    }
    this.sweepLater = false
    this.swept = at
    const old = at - KEEP_MS
    const chats = new Map<string, Rec[]>()
    const opens = new Map<string, Open>()
    for (const name of this.store.names('chats')) {
      if (name.endsWith('.before.json')) {
        const open = this.store.read<Open | null>(`chats/${name}`, null)
        if (!open || open.startedAt < old) this.store.drop(`chats/${name}`)
        else opens.set(name, open)
      } else if (name.endsWith('.json')) {
        const all = this.store.read<Rec[]>(`chats/${name}`, [])
        const kept = all.filter((r) => lastUse(r) >= old)
        if (kept.length !== all.length) kept.length ? this.store.write(`chats/${name}`, kept) : this.store.drop(`chats/${name}`)
        if (kept.length) chats.set(name, kept)
      } else this.store.drop(`chats/${name}`)
    }
    const folders = new Map<string, { at: number; files: Record<string, { id: string }> }>()
    for (const name of this.store.names('folders')) {
      const cache = this.store.read<{ at: number; files: Record<string, { id: string }> } | null>(`folders/${name}`, null)
      if (!cache || cache.at < old) this.store.drop(`folders/${name}`)
      else folders.set(`folders/${name}`, cache)
    }
    // How many things name each copy, and what all of them take.
    const sizes = this.store.sizes()
    const uses = new Map<string, number>()
    let total = 0
    const add = (ids: Iterable<string>): void => { for (const id of ids) { const n = uses.get(id) || 0; if (!n) total += sizes.get(id) || 0; uses.set(id, n + 1) } }
    const drop = (ids: Iterable<string>): void => { for (const id of ids) { const n = (uses.get(id) || 1) - 1; if (n) uses.set(id, n); else { uses.delete(id); total -= sizes.get(id) || 0 } } }
    const ofRec = (r: Rec): string[] => r.files.flatMap((f) => [f.b?.id, f.a?.id].filter((x): x is string => !!x))
    const ofFiles = (f?: Record<string, { id: string }>): string[] => Object.values(f || {}).map((e) => e.id)
    for (const recs of chats.values()) for (const r of recs) add(ofRec(r))
    for (const o of opens.values()) add(ofFiles(o.picture?.files))
    for (const c of folders.values()) add(ofFiles(c.files))
    const cap = this.opts.cap ?? CAP_BYTES
    // Too much: first whole folders, the one longest unused first, with the pictures of requests that are over. They can be read again.
    for (const [name, cache] of [...folders].sort((a, b) => a[1].at - b[1].at)) {
      if (total <= cap) break
      const its = [...opens].filter(([, o]) => folderName(o.root) === name)
      if (its.some(([, o]) => !o.closed)) continue
      for (const [n, o] of its) {
        opens.delete(n)
        this.store.drop(`chats/${n}`)
        drop(ofFiles(o.picture?.files))
      }
      this.store.drop(name)
      drop(ofFiles(cache.files))
    }
    // Then requests, the one longest left alone first: a fresh one, or one just taken back, goes last.
    for (const { name, r } of [...chats].flatMap(([name, recs]) => recs.map((r) => ({ name, r }))).sort((a, b) => lastUse(a.r) - lastUse(b.r))) {
      if (total <= cap) break
      const rest = chats.get(name)!.filter((x) => x !== r)
      chats.set(name, rest)
      rest.length ? this.store.write(`chats/${name}`, rest) : this.store.drop(`chats/${name}`)
      drop(ofRec(r))
    }
    this.store.remove([...sizes.keys()].filter((id) => !uses.has(id)))
  }
}
