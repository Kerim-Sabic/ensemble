// The way back, one job at a time: open a request (picture before), close it (picture after, what changed), show it,
// put files back, bring them back again, and forget. Runs in its own thread (worker.ts); the checks run it in place.
import fs from 'node:fs'
import { undoneNote, type UndoDiff, type UndoFile, type UndoPreview, type UndoRequest, type UndoResult, type UndoState } from '@shared/undo'
import { apply, type Applied, type Journal, JOURNAL, now, type Step } from './apply'
import { changes, type RecFile, type Work } from './record'
import { Store, type Hook } from './store'
import { NoWayBack, type Picture, take, TooSlow } from './take'

/** Copies and records are thrown away after this long, or when they grow past this much. */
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
}

/** A request under way, or the last one closed: how the folder was before it. */
interface Open { reqId: string; root: string; title: string; startedAt: number; picture?: Picture; why?: string; between: string[]; closed?: boolean }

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
})

export class Engine {
  readonly store: Store
  private swept = 0

  constructor(private opts: EngineOptions) {
    this.store = new Store(opts.dir, opts.hook)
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

  private picture(root: string, since?: number, also?: string[]): Promise<Picture> {
    return take(this.store, root, { since, also, data: this.opts.data, home: this.opts.home, budget: this.opts.budget })
  }

  /** How the folder is after a request. One that removed the folder itself left nothing in it. */
  private async afterwards(open: Open): Promise<Picture> {
    if (!fs.existsSync(open.root)) return { root: open.root, git: false, at: Date.now(), files: {}, skipped: {}, gone: [] }
    return this.picture(open.root, undefined, Object.keys(open.picture!.files))
  }

  async open(o: Opening): Promise<void> {
    let warm = false
    const prior = this.store.read<Open | null>(openName(o.chatId), null)
    if (o.carry && prior && prior.root === o.root) {
      // The same request goes on. What changed while nobody was at work is nobody's on the record.
      const rec = this.recs(o.chatId).find((r) => r.id === prior.reqId)
      const moved = (rec?.files || []).filter((f) => !stands(rec!, f, 'a')).map((f) => f.path)
      if (moved.length) this.store.write(openName(o.chatId), { ...prior, between: [...new Set([...prior.between, ...moved])] })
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
      open.why = e.message
      warm = e instanceof TooSlow && e.warm
    }
    this.store.write(openName(o.chatId), open)
    // Read once in the background, so the next request has its way back; not again after it has been read whole.
    if (warm) await take(this.store, o.root, { data: this.opts.data, home: this.opts.home, budget: WARM_MS }).catch(() => {})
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
        rec.files = changes(this.store, open.root, open.picture, after, open.startedAt, { work: c.work, others: c.others, shared: c.shared, between: open.between })
      } catch (e) {
        if (!(e instanceof NoWayBack)) throw e
        rec.why = e.message
      }
    } else rec.why = open.why
    // Said only where the record shows the team changing things: a question and an answer need no word about it.
    if (rec.why && !c.work.length) rec.why = undefined
    if (at >= 0) recs.splice(at, 1)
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

  preview(chatId: string, reqId: string): UndoPreview {
    const found = this.find(chatId, reqId)
    if (!found) return { ok: false, error: 'The kept copies of this request are gone.', files: [] }
    const { rec } = found
    if (rec.why) return { ok: false, error: rec.why, files: [] }
    const files = rec.files.map((f): UndoFile => {
      let state: UndoState
      if (f.unsure) state = 'unsure'
      else if (f.notKept) state = 'not-kept'
      else state = stands(rec, f, 'a') ? (f.b && !this.store.has(f.b.id) ? 'not-kept' : 'ready') : stands(rec, f, 'b') ? 'back' : 'changed-since'
      return { path: f.path, kind: f.kind, added: f.added, removed: f.removed, by: f.by, via: f.via, state, ticked: state === 'ready' && f.via !== null }
    })
    return { ok: true, request: summary(rec), files }
  }

  /** Takes back the chosen files of a request, or brings back what was taken. */
  apply(chatId: string, reqId: string, paths: string[] | null, kind: 'undo' | 'redo'): UndoResult {
    this.finish()
    const found = this.find(chatId, reqId)
    if (!found) return { ok: false, error: 'The kept copies of this request are gone.', done: [], left: [] }
    const { rec } = found
    const chosen = new Set(kind === 'redo' ? rec.undone?.paths || [] : paths || [])
    const steps: Step[] = rec.files.filter((f) => chosen.has(f.path) && !f.unsure && !f.notKept).map((f) => {
      const [from, to] = kind === 'undo' ? [f.a, f.b] : [f.b, f.a]
      return { path: f.path, from: from?.id ?? null, to: to?.id ?? null }
    })
    if (!steps.length) return { ok: false, error: kind === 'redo' ? 'There is nothing to bring back.' : 'No file was chosen.', done: [], left: [] }
    const journal: Journal = { op: Date.now().toString(36), chatId, reqId, kind, root: rec.root, since: kind === 'undo' ? rec.startedAt : rec.undone!.at, steps }
    this.store.write(JOURNAL, journal, true)
    this.store.hook('journal')
    const result = apply(this.store, journal)
    this.settle(journal, result)
    return { ok: true, ...result }
  }

  private settle(journal: Journal, result: Applied): void {
    const found = this.find(journal.chatId, journal.reqId)
    if (found) {
      const { recs, rec } = found
      const was = new Set(rec.undone?.paths || [])
      for (const p of result.done) if (journal.kind === 'undo') was.add(p)
      else was.delete(p)
      rec.undone = was.size ? { at: journal.kind === 'undo' ? Date.now() : rec.undone?.at || Date.now(), paths: [...was] } : undefined
      this.save(journal.chatId, recs)
    }
    // Taken back: the request is over, and whatever comes next is measured from here.
    this.store.drop(openName(journal.chatId))
    this.store.hook('settled')
    this.store.drop(JOURNAL)
  }

  /** Finishes a put-back the app did not live to finish. Says which chat's, and what was done. */
  finish(): { chatId: string; note: string } | null {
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

  forget(chatId: string): void {
    this.store.drop(recName(chatId))
    this.store.drop(openName(chatId))
    this.sweep()
  }

  sweep(at = Date.now()): void {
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
        const kept = all.filter((r) => r.endedAt >= old)
        if (kept.length !== all.length) kept.length ? this.store.write(`chats/${name}`, kept) : this.store.drop(`chats/${name}`)
        if (kept.length) chats.set(name, kept)
      } else this.store.drop(`chats/${name}`)
    }
    const folders = new Map<string, { at: number; files: Record<string, { id: string }> }>()
    for (const name of this.store.names('folders')) {
      const cache = this.store.read<{ at: number; files: Record<string, { id: string }> } | null>(`folders/${name}`, null)
      if (!cache || cache.at < old) this.store.drop(`folders/${name}`)
      else folders.set(name, cache)
    }
    for (;;) {
      const keep = new Set<string>()
      for (const recs of chats.values()) for (const r of recs) for (const f of r.files) { if (f.b) keep.add(f.b.id); if (f.a) keep.add(f.a.id) }
      for (const o of opens.values()) for (const e of Object.values(o.picture?.files || {})) keep.add(e.id)
      for (const c of folders.values()) for (const e of Object.values(c.files)) keep.add(e.id)
      if (this.store.sweep(keep) <= (this.opts.cap ?? CAP_BYTES)) return
      // Too much: the oldest request goes first, then the oldest folder's copies.
      const oldest = [...chats].flatMap(([name, recs]) => recs.map((r) => ({ name, r }))).sort((a, b) => a.r.endedAt - b.r.endedAt)[0]
      if (oldest) {
        const left = chats.get(oldest.name)!.filter((r) => r !== oldest.r)
        left.length ? chats.set(oldest.name, left) : chats.delete(oldest.name)
        left.length ? this.store.write(`chats/${oldest.name}`, left) : this.store.drop(`chats/${oldest.name}`)
        continue
      }
      const open = [...opens][0]
      const folder = [...folders].sort((a, b) => a[1].at - b[1].at)[0]
      if (open) { opens.delete(open[0]); this.store.drop(`chats/${open[0]}`) }
      else if (folder) { folders.delete(folder[0]); this.store.drop(`folders/${folder[0]}`) }
      else return
    }
  }
}
