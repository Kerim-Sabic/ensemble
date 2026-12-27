// The way back, one job at a time: open a request (picture before), close it (picture after, what changed), show it,
// put files back, bring them back again, and forget. Runs in its own thread (worker.ts); the checks run it in place.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { type UndoDiff, type UndoFile, type UndoPreview, type UndoRequest, type UndoResult, type UndoState } from '@shared/undo'
import { apply, type Applied, type Journal, JOURNAL, now, type Step } from './apply'
import type { StayReason, TimeFile, TimePlan, TimeResult } from '@shared/time'
import { lineOf, type Mark, type RawMoment, sizesOf, wayTo } from './line'
import { changes, inFolder, type RecFile, type Work } from './record'
import { Store, type Hook } from './store'
import { type Ages, agesOf, surely } from '../sure-time'
import { AFTER_BUDGET_MS, folderName, NO_ROOM, NoWayBack, type Picture, READING, take, TooSlow } from './take'

/** Copies and records are thrown away after this long unused, or when they grow past this much. */
export const KEEP_MS = 14 * 86400e3
export const CAP_BYTES = 1024 * 1024 * 1024
/** A moment stays at least this long after its last use, however full the drive is. */
export const LEAST_MS = 3 * 86400e3
/** Once a folder took too long, its copies are filled in behind, so the next request has a way back. */
const WARM_MS = 45_000
const SHOWN = 400_000

interface Rec {
  id: string
  chatId: string
  root: string
  /** The row that asked for it. Its words stay in the chat and are never kept here, so forgetting them there is enough. */
  row?: string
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
  /** How the folder was at moments within it (line.ts). */
  marks?: Mark[]
  /** Not a request: work of this task joined from a copy of its own. */
  task?: string
  /** Not a request: the person went back to this moment. */
  back?: { to: string; from: string }
  /** A record after it was cleared: it is no part of the line any more. */
  cut?: true
}

/** A request under way, or the last one closed: how the folder was before it. */
interface Open { reqId: string; root: string; row?: string; startedAt: number; picture?: Picture; why?: string; between: string[]; closed?: boolean; blind?: boolean; left?: Record<string, string>; marks?: Mark[]; task?: string; pre?: Record<string, string>; joined?: Work[] }
/** `pre`: how it was right before work from a copy came in; `joined`: what came in so, as a step of whoever did that work. */
/** `left` of Open: how it left each file it changed, by its bytes' name ('' for none), so that what changes before it is carried on is known. */

export interface Opening { chatId: string; reqId: string; root: string; row?: string; at: number; carry: boolean; /** Work of this task comes in now, and nothing else happens. */ task?: string; /** The drive has no room for copies. */ full?: boolean }
export interface Joining { chatId: string; root: string; at: number; task: string; full?: boolean }
/** `files`: what git says came in, as full paths. Null: nothing came in. */
export interface Joined { chatId: string; task: string; agent: string; files: string[] | null; start: number; turnIds: string[] }
export interface Marking { chatId: string; reqId: string; at: number; task?: string }
export interface Closing { chatId: string; /** Only this one: another may have begun since. */ reqId?: string; /** The app itself wrote these, so they are nobody's doubt. */ own?: string[]; work: Work[]; others: string[]; shared: boolean; turnId?: string; turnIds: string[] }

export interface EngineOptions { dir: string; data: string; home?: string; /** See refused() in take.ts. */ own?: string[]; budget?: number; cap?: number; hook?: Hook }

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

/** As the engine lists a request: which row asked for it, and its name still to be looked up. */
export type Listed = UndoRequest & { row?: string }
const summary = (r: Rec): Listed => ({
  id: r.id, chatId: r.chatId, title: '', row: r.row, startedAt: r.startedAt, endedAt: r.endedAt, turnId: r.turnId, turnIds: r.turnIds,
  ...(r.why ? { why: r.why } : {}), files: r.files.length, names: r.files.slice(0, 200).map((f) => f.path), state: r.undone?.paths.length ? 'undone' : 'done', ...(r.undone?.paths.length ? { undone: r.undone.paths.length } : {}),
  rest: r.files.filter((f) => !f.unsure && !f.notKept && !r.undone?.paths.includes(f.path)).length,
})
const lastUse = (r: Rec): number => Math.max(r.endedAt, r.touched || 0)
const STRAYS = 'strays.json'
/** Put-backs cut off whose folder was not there since: its drive is not connected, or it was moved. */
const WAITING = 'waiting.json'
/** How long each piece has surely been left alone (sure-time.ts). */
const AGES = 'ages.json'
/** Which moments of a chat were cleared. Apart from its records: a chat can have none left. */
const thinName = (chatId: string): string => `thin/${safe(chatId)}.json`
interface Thinned { at: number; why: 'room' | 'age' }
/** A request has at most so many moments within it; the oldest goes first. */
const MARKS = 24
/** A moment within a request is a picture taken while the team works: it is given up sooner. */
const MARK_BUDGET_MS = 2_000
/** Something of the copies, for the one budget of what the app keeps (src/main/storage). `again`: a folder can be read again, a moment is nowhere else. */
export interface Held { key: string; bytes: number; used: number; until?: number; again: 'yes' | 'no'; chatId?: string }
const idsOfMarks = (marks?: Mark[]): string[] => (marks || []).flatMap((m) => Object.values(m.files).filter((x): x is string => !!x))
const idsOfRec = (r: Rec): string[] => [...r.files.flatMap((f) => [f.b?.id, f.a?.id].filter((x): x is string => !!x)), ...idsOfMarks(r.marks)]
const idsOfSteps = (list: Journal[]): string[] => list.flatMap((j) => j.steps.flatMap((x) => [x.from, x.to].filter((id): id is string => !!id)))
const idsOfFiles = (f?: Record<string, { id: string }>): string[] => Object.values(f || {}).map((e) => e.id)
const FULL = 'The disk is full. Nothing was changed.'
/** The place of a drive itself, as Macs and Linux have it. */
const MOUNT = /^\/(?:Volumes|mnt|media(?:\/[^/]+)?|run\/media\/[^/]+)\/[^/]+\/?$/
/** What a folder that is not there lay in is there: it was deleted. Without that its drive is away, or all of it was moved. */
const deleted = (root: string): boolean => {
  try { return !MOUNT.test(root) && fs.statSync(path.dirname(root)).isDirectory() } catch { return false }
}
const awayWords = (root: string): string => `The folder ${path.basename(root) || root} is not where it was. Put it back in its place, or connect its drive, and try again.`
const STAYS: Record<StayReason, string> = { yours: 'it holds changes the team did not make', maybe: 'it may be yours', 'not-kept': 'no copy of it was kept', cleared: 'its copy was cleared' }
const sorted = <T>(o: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)))
const isFull = (e: unknown): boolean => ['ENOSPC', 'EDQUOT'].includes((e as NodeJS.ErrnoException).code || '')
/** What a picture says of a file: its bytes, or that it is there and not kept. */
const marks = (p: Picture): Record<string, string> => ({
  ...Object.fromEntries(Object.entries(p.files).map(([f, e]) => [f, e.id])), ...Object.fromEntries(Object.entries(p.skipped).map(([f, s]) => [f, `${s.size}:${s.mtime}`])),
})

export class Engine {
  readonly store: Store
  private swept = -Infinity
  /** The clock, and the time since the computer started, which nobody can set. */
  now = (): number => Date.now()
  up = (): number => os.uptime() * 1000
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
    const reading = take(this.store, root, { data: this.opts.data, home: this.opts.home, own: this.opts.own, budget: WARM_MS, breathe: () => this.breathe(epoch) }).then(() => {}, () => {}).then(() => {
      this.warming.delete(root)
      // Nobody wants it any more (its chat is gone, or this was switched off): what was read by then goes too.
      if ((this.sweepLater || this.wiped !== epoch) && !this.warming.size) this.sweep()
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
    return this.recs(chatId).filter((r) => (r.files.length || r.why) && !r.back && !r.task).map(summary).sort((a, b) => b.startedAt - a.startedAt)
  }

  private picture(root: string, since?: number, also?: string[], budget = this.opts.budget): Promise<Picture> {
    return take(this.store, root, { since, also, data: this.opts.data, home: this.opts.home, own: this.opts.own, budget })
  }

  /** How the folder is after a request. One that removed the folder itself left nothing in it. */
  private async afterwards(open: Open): Promise<Picture> {
    // With its drive or the folder above it nothing was deleted: it is away.
    if (!fs.existsSync(open.root) && !deleted(open.root)) throw new NoWayBack('The folder was not there any more when this ended.')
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
    const open: Open = { reqId: o.reqId, root: o.root, row: o.row, startedAt: o.at, between: [], ...(o.task ? { task: o.task } : {}) }
    try {
      if (o.full) throw new NoWayBack(NO_ROOM)
      open.picture = await this.picture(o.root, o.at)
      this.ours(o, open.picture)
    } catch (e) {
      if (!(e instanceof NoWayBack)) throw e
      open.why = this.warming.has(o.root) ? READING : e.message
      warm = e instanceof TooSlow && e.warm
    }
    this.store.write(openName(o.chatId), open)
    // Read once in the background, so the next request has its way back; not again after it has been read whole.
    if (warm) this.warm(o.root)
  }

  /** What the app itself brought in right before is no riddle, however short ago that was: it is as that record left it. */
  private ours(o: Opening, picture: Picture): void {
    const last = this.recs(o.chatId).at(-1)
    if (!last?.task || last.root !== o.root) return
    for (const f of last.files) {
      const is = picture.files[f.path]
      if (is?.unsure && f.a?.id === is.id) is.unsure = undefined
      if (!is && !f.a) picture.gone = picture.gone.filter((g) => g !== f.path)
    }
  }

  async close(c: Closing): Promise<UndoRequest[]> {
    const open = this.store.read<Open | null>(openName(c.chatId), null)
    if (!open || (c.reqId && open.reqId !== c.reqId)) return this.list(c.chatId)
    const recs = this.recs(c.chatId)
    const at = recs.findIndex((r) => r.id === open.reqId)
    const rec: Rec = { id: open.reqId, chatId: c.chatId, root: open.root, row: open.row, startedAt: open.startedAt, endedAt: Date.now(), turnId: c.turnId, turnIds: c.turnIds, files: [], ...(open.task ? { task: open.task } : {}) }
    if (open.picture) {
      try {
        const after = await this.afterwards(open)
        rec.files = changes(this.store, open.root, open.picture, after, open.startedAt, { work: [...c.work, ...(open.joined || [])], others: c.others, shared: c.shared, between: open.blind ? [...new Set([...Object.keys(open.picture.files), ...Object.keys(after.files)])] : open.between })
        if (!fs.existsSync(open.root)) rec.rootGone = true
        if (c.own) {
          const own = new Set(c.own.map((f) => f.toLowerCase()))
          for (const f of rec.files) if (own.has(f.path.toLowerCase())) delete f.doubt
        }
        const within = this.marksOf(open, rec.files)
        if (within.length) rec.marks = within
        const [was, is] = [marks(open.picture), marks(after)]
        open.left = Object.fromEntries([...new Set([...Object.keys(was), ...Object.keys(is)])].filter((f) => was[f] !== is[f]).map((f) => [f, is[f] || '']))
      } catch (e) {
        if (!(e instanceof NoWayBack)) throw e
        rec.why = e.message
      }
    } else rec.why = open.why
    // Said only where the record shows the team changing things: a question and an answer need no word about it.
    if (rec.why && !c.work.length && !c.own) rec.why = undefined
    if (at >= 0) {
      // Carried on after some of it was taken back by hand: what is back stays known as such.
      const [was] = recs.splice(at, 1)
      if (was.touched) rec.touched = was.touched
    }
    if (rec.files.length || rec.why) recs.push(rec)
    this.save(c.chatId, recs)
    this.store.hook('closed')
    this.store.write(openName(c.chatId), { ...open, closed: true })
    if (Math.abs(this.up() - this.swept) > 3600e3) this.sweep()
    return this.list(c.chatId)
  }

  /** How the folder is right now, in the middle of a request: a moment of its own when it is not as at the last one. */
  async mark(m: Marking): Promise<boolean> {
    const open = this.store.read<Open | null>(openName(m.chatId), null)
    if (!open?.picture || open.closed || open.blind || open.reqId !== m.reqId || !fs.existsSync(open.root)) return false
    let is: Picture
    try { is = await this.picture(open.root, undefined, Object.keys(open.picture.files), Math.min(this.opts.budget ?? MARK_BUDGET_MS, MARK_BUDGET_MS)) } catch (e) {
      if (!(e instanceof NoWayBack)) throw e
      return false
    }
    const was = open.picture
    const files: Mark['files'] = {}
    for (const f of new Set([...Object.keys(was.files), ...Object.keys(is.files)])) {
      if (was.skipped[f] || is.skipped[f] || was.files[f]?.id === is.files[f]?.id) continue
      files[f] = is.files[f]?.id ?? null
    }
    const marks = open.marks || []
    if (JSON.stringify(sorted(files)) === JSON.stringify(sorted(marks.at(-1)?.files || {}))) return false
    marks.push({ n: (marks.at(-1)?.n || 0) + 1, at: m.at, ...(m.task ? { task: m.task } : {}), files })
    this.store.write(openName(m.chatId), { ...open, marks: marks.slice(-MARKS) })
    return true
  }

  /**
   * Work from a copy of the project is about to come in, by the app's own hand. With nobody at work it is a record of
   * its own; within a request it is a step of whoever did the work, and seen like any other.
   */
  async joining(j: Joining): Promise<void> {
    const open = this.store.read<Open | null>(openName(j.chatId), null)
    if (!open || open.closed || open.root !== j.root) return this.open({ chatId: j.chatId, reqId: `j${j.at.toString(36)}${Math.random().toString(36).slice(2, 6)}`, root: j.root, at: j.at, carry: false, task: j.task, full: j.full })
    if (!open.picture) return
    try { this.store.write(openName(j.chatId), { ...open, pre: marks(await this.picture(j.root, undefined, Object.keys(open.picture.files))) }) } catch (e) { if (!(e instanceof NoWayBack)) throw e }
  }

  async joined(j: Joined): Promise<UndoRequest[]> {
    const open = this.store.read<Open | null>(openName(j.chatId), null)
    if (!open) return this.list(j.chatId)
    const rels = (j.files || []).map((f) => inFolder(open.root, f)).filter((f): f is string => !!f)
    if (open.task === j.task) {
      if (rels.length) await this.close({ chatId: j.chatId, work: [], others: [], shared: false, own: rels, turnIds: j.turnIds })
      // Over either way: a turn that goes on later is measured from there.
      this.store.drop(openName(j.chatId))
      return this.list(j.chatId)
    }
    const { pre, ...rest } = open
    if (!pre || !open.picture || !rels.length) return this.list(j.chatId)
    const mine = new Set(rels)
    try {
      const is = marks(await this.picture(open.root, undefined, Object.keys(open.picture.files)))
      const seen = [...new Set([...Object.keys(pre), ...Object.keys(is)])].filter((f) => pre[f] !== is[f] && mine.has(f.toLowerCase()))
        .map((f) => ({ path: path.join(open.root, f), from: pre[f] ?? null, to: is[f] ?? null, sure: true }))
      const step: Work = { agent: j.agent, kind: 'command', start: j.start, end: Date.now(), saw: { seen, gone: [], names: [] } }
      this.store.write(openName(j.chatId), { ...rest, joined: [...(open.joined || []), step] })
    } catch (e) { if (!(e instanceof NoWayBack)) throw e }
    await this.mark({ chatId: j.chatId, reqId: open.reqId, at: Date.now(), task: j.task })
    return this.list(j.chatId)
  }

  /** The moments within a request that is over: of the files it changed in the end, and only where one is unlike the next. */
  private marksOf(open: Open, files: RecFile[]): Mark[] {
    const ends = new Map(files.filter((f) => !f.unsure && !f.notKept).map((f) => [f.path, f.a?.id ?? null]))
    const out: Mark[] = []
    let last = ''
    for (const m of open.marks || []) {
      const its = sorted(Object.fromEntries(Object.entries(m.files).filter(([f]) => ends.has(f))))
      const key = JSON.stringify(its)
      if (key === '{}' || key === last) continue
      last = key
      out.push({ ...m, files: its })
    }
    // The last one is how the request left everything: that is the request's own moment.
    if (last && last === JSON.stringify(sorted(Object.fromEntries(ends)))) out.pop()
    return out
  }

  /** The moments of a chat, with those of the request under way. */
  line(chatId: string): { moments: RawMoment[]; here: string | null; back?: { from: string; at: number }; thinned?: Thinned } {
    const thinned = this.store.read<Thinned | null>(thinName(chatId), null)
    return { ...lineOf(this.recs(chatId)), ...(thinned ? { thinned } : {}) }
  }

  /** What going back to a moment would do, file by file, as the folder is now. Writes nothing. */
  private look(chatId: string, id: string): { files: (TimeFile & { from: string | null; to: string | null })[]; way: NonNullable<ReturnType<typeof wayTo>>; root: string; rootGone: boolean } | { error: string } {
    const recs = this.recs(chatId).filter((r) => !r.cut)
    const way = wayTo(recs, id)
    if (!way) return { error: 'The copies of this moment were cleared.' }
    const newest = recs.at(-1)!
    const root = newest.root
    // The chat works in another folder since: the older moments are of the other one.
    if (way.crossed.some((r) => (r as Rec).root !== root) || recs.some((r) => r.root !== root && id.split('~')[0] === r.id)) return { error: 'The chat has moved to another folder since then.' }
    const away = this.missing(newest)
    if (away) return { error: away }
    const files: (TimeFile & { from: string | null; to: string | null })[] = []
    for (const f of way.files) {
      const at = now(root, f.path)
      const holds = (want: string | null): boolean => (want ? at.kind === 'file' && at.id === want
        : at.kind === 'absent' || at.kind === 'case' || (at.kind === 'folder' && way.files.some((o) => o.path.startsWith(`${f.path}/`))))
      if (!f.notKept && holds(f.to)) continue
      const stays: StayReason | undefined = f.notKept ? 'not-kept' : f.broken || !holds(f.from) ? 'yours' : f.to && !this.store.has(f.to) ? 'cleared' : f.doubt ? 'maybe' : undefined
      files.push({ path: f.path, does: f.to === null ? 'remove' : f.from === null ? 'add' : 'change', ...(stays ? { stays } : {}), from: f.from, to: f.to })
    }
    return { files: files.sort((a, b) => a.path.localeCompare(b.path)), way, root, rootGone: !!newest.rootGone }
  }

  plan(chatId: string, id: string): Omit<TimePlan, 'title' | 'gaps' | 'outside'> & { gaps: { row?: string; task?: string }[] } {
    const seen = this.look(chatId, id)
    if ('error' in seen) return { ok: false, error: seen.error, id, at: 0, files: [], gaps: [] }
    return { ok: true, id, at: seen.way.at, files: seen.files.map(({ from: _f, to: _t, ...f }) => f), gaps: seen.way.crossed.filter((r) => r.why).map((r) => ({ row: r.row, task: r.task })) }
  }

  /**
   * Goes back to a moment: every file that is surely the team's alone is as it was then, all in one step that a crash
   * does not leave half done. `maybe`: also those that changed while the team worked and may be the person's.
   */
  go(chatId: string, id: string, maybe: boolean): TimeResult {
    this.finish()
    const no = (error: string, left: TimeResult['left'] = []): TimeResult => ({ ok: false, error, done: [], left })
    const held = this.begun(chatId)
    if (held) return no(held)
    const seen = this.look(chatId, id)
    if ('error' in seen) return no(seen.error)
    const { files, way, root } = seen
    const from = this.line(chatId).here
    const left: TimeResult['left'] = files.filter((f) => f.stays && !(maybe && f.stays === 'maybe')).map((f) => ({ path: f.path, why: STAYS[f.stays!] }))
    let goes = files.filter((f) => !f.stays || (maybe && f.stays === 'maybe'))
    const chosen = new Set(goes.map((f) => f.path))
    // A file under its new name stays while its old one does not come back: it would be nowhere.
    goes = goes.filter((f) => {
      const old = f.to === null ? files.find((o) => o !== f && o.to !== null && o.to === f.from) : undefined
      if (!old || chosen.has(old.path) || now(root, old.path).kind === 'file') return true
      left.push({ path: f.path, why: `it is ${path.posix.basename(old.path)} under its new name` })
      return false
    })
    if (!goes.length) return no(left.length ? 'Nothing was changed. What is different since then stays as it is.' : 'Everything is as it was then already.', left)
    const journal: Journal = { op: Date.now().toString(36), chatId, reqId: `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, kind: 'go', to: id, was: from ?? undefined, root, since: way.since, ...(fs.existsSync(root) ? {} : { bare: true as const }), steps: goes.map((f) => ({ path: f.path, from: f.from, to: f.to })) }
    try { this.store.write(JOURNAL, journal, true) } catch (e) {
      if (!isFull(e)) throw e
      return no(FULL)
    }
    this.store.hook('journal')
    const result = this.carryOut(journal)
    if (!result) return no(awayWords(root))
    return { ok: true, done: result.done, left: [...result.left, ...left], ...(from ? { from } : {}) }
  }

  private find(chatId: string, reqId: string): { recs: Rec[]; rec: Rec } | null {
    const recs = this.recs(chatId)
    const rec = recs.find((r) => r.id === reqId)
    return rec ? { recs, rec } : null
  }

  /** Why nothing can be put into the chat's folder: it is not there, and it was not this request that removed it. */
  private missing(rec: Rec): string | null {
    if (fs.existsSync(rec.root) || (rec.rootGone && deleted(rec.root))) return null
    return awayWords(rec.root)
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
    const held = this.begun(chatId)
    if (held) return { ok: false, error: held, done: [], left: [] }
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
    const journal: Journal = { op: Date.now().toString(36), chatId, reqId, kind, root: rec.root, since: kind === 'undo' ? rec.startedAt : rec.undone!.at, ...(fs.existsSync(rec.root) ? {} : { bare: true as const }), steps }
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
    const result = this.carryOut(journal)
    if (!result) return { ok: false, error: awayWords(rec.root), done: [], left: [] }
    return { ok: true, done: result.done, left: [...result.left, ...alone] }
  }

  // ───────────── a put-back whose folder is away ─────────────

  private waiting(): Journal[] {
    return this.store.read<Journal[]>(WAITING, []).filter((j) => j && typeof j.root === 'string' && Array.isArray(j.steps))
  }

  /** The folder a put-back is for is not there: files it does not find would be taken for deleted ones. */
  private away(j: Journal): boolean {
    try { return !fs.statSync(j.root).isDirectory() } catch { return !(j.bare && deleted(j.root)) }
  }

  /** It waits for its folder, apart from the one journal, so that other chats can go on. The copies it needs stay. */
  private park(journal: Journal): void {
    this.store.write(WAITING, [...this.waiting().filter((j) => j.op !== journal.op), journal], true)
    this.store.hook('parked')
    this.store.drop(JOURNAL)
  }

  /** Why nothing can be put back in this chat now: something begun before is not at its end. */
  private begun(chatId: string): string | null {
    if (this.store.read<Journal | null>(JOURNAL, null)) return FULL
    const j = this.waiting().find((x) => x.chatId === chatId)
    return j ? awayWords(j.root) : null
  }

  /** Does what the journal says and writes down what came of it. Null: the folder is not there, or went meanwhile, so it waits. */
  private carryOut(journal: Journal): Applied | null {
    const result = this.away(journal) ? null : apply(this.store, journal)
    const there = !!result && !this.away(journal)
    // What was done is done, whether or not there is room left to note it: the journal stays, and the next start notes it.
    try { there ? this.settle(journal, result) : this.park(journal) } catch (e) { if (!isFull(e)) throw e }
    return there ? result : null
  }

  private settle(journal: Journal, result: Applied): void {
    if (result.stray.length) this.store.write(STRAYS, [...this.store.read<string[]>(STRAYS, []), ...result.stray])
    const found = this.find(journal.chatId, journal.reqId)
    if (journal.last) { /* nobody asks for it any more */ } else if (journal.kind === 'go') this.wentBack(journal, result)
    else if (found) {
      const { recs, rec } = found
      const was = new Set(rec.undone?.paths || [])
      for (const p of result.done) if (journal.kind === 'undo') was.add(p)
      else was.delete(p)
      rec.undone = was.size ? { at: journal.kind === 'undo' ? Date.now() : rec.undone?.at || Date.now(), paths: [...was] } : undefined
      rec.touched = Date.now()
      this.save(journal.chatId, recs)
    }
    // Taken back: the request is over, and whatever comes next is measured from here.
    if (!journal.last) this.store.drop(openName(journal.chatId))
    this.store.hook('settled')
    this.store.drop(JOURNAL)
    const waiting = this.waiting()
    const rest = waiting.filter((j) => j.op !== journal.op)
    if (rest.length !== waiting.length) rest.length ? this.store.write(WAITING, rest) : this.store.drop(WAITING)
    if (journal.last) this.sweep()
  }

  /** Going back is a record like a request's, from how things were to how they are now, so it can be gone back on. */
  private wentBack(journal: Journal, result: Applied): void {
    const recs = this.recs(journal.chatId).filter((r) => r.id !== journal.reqId)
    const done = new Set(result.done)
    const sizes = sizesOf(recs)
    const side = (id: string | null): RecFile['a'] => (id ? { id, size: sizes.get(id) ?? this.store.get(id)?.length ?? 0 } : null)
    const files = journal.steps.filter((s) => done.has(s.path)).map((s): RecFile => ({
      path: s.path, kind: s.from === null ? 'new' : s.to === null ? 'deleted' : 'changed', b: side(s.from), a: side(s.to), added: null, removed: null, by: [], via: null,
    }))
    if (!files.length) return
    // Later than every record there is, whatever the clock says.
    const at = Math.max(Date.now(), ...recs.map((r) => Math.max(r.startedAt, r.endedAt) + 1))
    recs.push({ id: journal.reqId, chatId: journal.chatId, root: journal.root, startedAt: at, endedAt: at, turnIds: [], files, back: { to: journal.to!, from: journal.was || '' } })
    this.save(journal.chatId, recs)
  }

  /**
   * Finishes a put-back the app did not live to finish, and one that waited for its folder. Says which chat's, and what
   * was done; `more`: there may be another. `all` false: only the one that was cut off, for what makes room.
   */
  finish(all = true): { chatId: string; row?: string; files: string[]; back: boolean; to?: string; more?: true } | null {
    const strays = this.store.read<string[]>(STRAYS, [])
    if (strays.length) {
      // One on a drive that is not there is still there.
      const rest = strays.filter((f) => { try { fs.rmSync(f, { force: true }); return !fs.existsSync(path.dirname(f)) } catch { return true } })
      rest.length ? this.store.write(STRAYS, rest) : this.store.drop(STRAYS)
    }
    const cut = this.store.read<Journal | null>(JOURNAL, null)
    for (const journal of [...(cut ? [cut] : []), ...(all ? this.waiting().filter((j) => j.op !== cut?.op) : [])]) {
      if (journal !== cut && this.away(journal)) continue
      const row = this.find(journal.chatId, journal.reqId)?.rec.row
      const result = this.carryOut(journal)
      if (result?.done.length && !journal.last) return { chatId: journal.chatId, row, files: result.done, back: journal.kind === 'redo', ...(journal.to ? { to: journal.to } : {}), ...(this.waiting().length ? { more: true as const } : {}) }
    }
    return null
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
  forget(chatId: string): void {
    this.finish(false)
    // One that is not at its end comes to it, now or once its folder is there: half of the folder would be of then.
    for (const j of this.waiting().filter((x) => x.chatId === chatId && !this.away(x))) this.carryOut(j)
    const roots = new Set([...this.recs(chatId).map((r) => r.root), this.store.read<Open | null>(openName(chatId), null)?.root].filter((r): r is string => !!r))
    this.store.drop(recName(chatId))
    this.store.drop(openName(chatId))
    this.store.drop(thinName(chatId))
    const waiting = this.waiting()
    if (waiting.some((j) => j.chatId === chatId)) this.store.write(WAITING, waiting.map((j) => (j.chatId === chatId ? { ...j, last: true as const } : j)))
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
    this.finish(false)
    const chats = new Set(this.store.names('chats').filter((n) => n.endsWith('.json')).map((n) => n.replace(/(\.before)?\.json$/, '')))
    this.wiped++
    this.sweepLater = false
    // One cut off in the middle keeps what it needs to come to its end: half of a folder would be of then and half of now.
    const cut = this.store.read<Journal | null>(JOURNAL, null)
    const waiting = [...this.waiting(), ...(cut ? [cut] : [])]
    if (waiting.length) {
      const needed = new Set(idsOfSteps(waiting))
      this.store.remove([...this.store.sizes().keys()].filter((id) => !needed.has(id)))
      for (const sub of ['chats', 'folders', 'thin']) for (const n of this.store.names(sub)) this.store.drop(`${sub}/${n}`)
      this.store.drop(AGES)
      if (this.waiting().length) this.store.write(WAITING, this.waiting().map((j) => ({ ...j, last: true as const })))
      if (cut) this.store.write(JOURNAL, { ...cut, last: true as const }, true)
    } else this.store.wipe()
    return [...chats]
  }

  /** Notes that these moments of a chat went, so the line says that it begins later than the work did. */
  private thin(file: string, all: Rec[], gone: Rec[], why: Thinned['why']): void {
    // What is older and stays for its own undo has a hole after it.
    for (const r of all.slice(0, Math.max(...gone.map((g) => all.indexOf(g))))) r.cut = true
    const name = `thin/${file}`
    const was = this.store.read<Thinned | null>(name, null)
    this.store.write(name, { at: Math.max(was?.at || 0, ...gone.map((r) => r.startedAt)), why } satisfies Thinned)
  }

  /** Everything that names copies: the requests of each chat, the pictures of those under way or last closed, the folders as last read. */
  private naming(): { recs: { name: string; r: Rec }[]; opens: { name: string; o: Open }[]; folders: { name: string; at: number; ids: string[] }[] } {
    const chats = this.store.names('chats').filter((n) => n.endsWith('.json')).map((n) => `chats/${n}`)
    return {
      recs: chats.filter((n) => !n.endsWith('.before.json')).flatMap((name) => this.store.read<Rec[]>(name, []).map((r) => ({ name, r }))),
      opens: chats.filter((n) => n.endsWith('.before.json')).flatMap((name) => { const o = this.store.read<Open | null>(name, null); return o ? [{ name, o }] : [] }),
      folders: this.store.names('folders').flatMap((n) => { const c = this.store.read<{ at: number; files: Record<string, { id: string }> } | null>(`folders/${n}`, null); return c ? [{ name: `folders/${n}`, at: c.at, ids: idsOfFiles(c.files) }] : [] }),
    }
  }

  /** How long each of them has surely been left alone, by its name here. A clock that is wrong makes nothing old. */
  private ages(): (key: string, ms: number) => boolean {
    const { recs, opens, folders } = this.naming()
    const all = [...recs.map(({ name, r }) => ({ key: `${name}|${r.id}`, used: lastUse(r) })), ...opens.map(({ name, o }) => ({ key: name, used: o.startedAt })), ...folders.map((f) => ({ key: f.name, used: f.at }))]
    const is: Ages = agesOf(this.store.read<unknown>(AGES, null), all, this.now(), this.up())
    // On a full drive it goes by what it knows: making room must not need any.
    try { this.store.write(AGES, is) } catch (e) { if (!isFull(e)) throw e }
    // The way back of a chat whose folder is away is needed once that is there again.
    const waits = new Set(this.waiting().map((j) => recName(j.chatId)))
    return (key, ms) => !waits.has(key.split('|')[0]) && surely(is.of[key] ?? {}, ms)
  }

  /** What is kept, piece by piece. A copy several pieces name counts for the one that would go last, so the sizes add up to what is on the disk. */
  held(): Held[] {
    const sizes = this.store.sizes()
    const take = (ids: Iterable<string>): number => {
      let n = 0
      for (const id of ids) { n += sizes.get(id) || 0; sizes.delete(id) }
      return n
    }
    const { recs, opens, folders } = this.naming()
    const its = (name: string): Open[] => opens.filter(({ o }) => folderName(o.root) === name).map(({ o }) => o)
    const all = (f: { name: string; ids: string[] }): string[] => [...f.ids, ...its(f.name).flatMap((o) => [...idsOfFiles(o.picture?.files), ...idsOfMarks(o.marks)])]
    const inUse = (f: { name: string }): boolean => its(f.name).some((o) => !o.closed)
    // A folder somebody is at work in goes after everything else.
    const first = new Map(folders.filter(inUse).map((f) => [f.name, take(all(f))]))
    const out: Held[] = recs.sort((a, b) => lastUse(b.r) - lastUse(a.r)).map(({ name, r }) => ({ key: `${name}|${r.id}`, bytes: take(idsOfRec(r)), used: lastUse(r), until: lastUse(r) + LEAST_MS, again: 'no', chatId: r.chatId }))
    for (const f of folders.sort((a, b) => b.at - a.at)) {
      out.push({ key: f.name, bytes: first.get(f.name) ?? take(all(f)), used: f.at, again: 'yes' })
    }
    return out
  }

  /** Room is needed: this piece goes now. A folder somebody is at work in stays, and so does a moment used in the last days. */
  shed(key: string): { ok: boolean; chatId?: string } {
    this.finish(false)
    // A folder half read in the background has copies nothing names yet.
    if (this.warming.size || fs.existsSync(path.join(this.store.dir, JOURNAL))) return { ok: false }
    const { recs, opens, folders } = this.naming()
    const [name, id] = key.split('|')
    let ids: string[]
    let chatId: string | undefined
    if (id) {
      const its = recs.filter((x) => x.name === name)
      const r = its.find((x) => x.r.id === id)?.r
      if (!r || !this.ages()(key, LEAST_MS)) return { ok: false }
      const all = its.map((x) => x.r)
      this.thin(name.slice('chats/'.length), all, [r], 'room')
      const rest = all.filter((x) => x !== r)
      rest.length ? this.store.write(name, rest) : this.store.drop(name)
      ids = idsOfRec(r)
      chatId = r.chatId
    } else {
      const f = folders.find((x) => x.name === name)
      const its = opens.filter(({ o }) => folderName(o.root) === name)
      if (!f || its.some(({ o }) => !o.closed)) return { ok: false }
      for (const x of its) this.store.drop(x.name)
      this.store.drop(name)
      ids = [...f.ids, ...its.flatMap(({ o }) => [...idsOfFiles(o.picture?.files), ...idsOfMarks(o.marks)])]
    }
    const left = this.naming()
    const used = new Set([...left.recs.flatMap(({ r }) => idsOfRec(r)), ...left.opens.flatMap(({ o }) => [...idsOfFiles(o.picture?.files), ...idsOfMarks(o.marks)]), ...left.folders.flatMap((f) => f.ids), ...idsOfSteps(this.waiting())])
    this.store.remove(ids.filter((x) => !used.has(x)))
    return { ok: true, chatId }
  }

  sweep(): void {
    this.finish(false)
    // A folder half read in the background has copies nothing names yet.
    if (this.warming.size) {
      this.sweepLater = true
      return
    }
    this.sweepLater = false
    this.swept = this.up()
    const old = this.ages()
    const chats = new Map<string, Rec[]>()
    const opens = new Map<string, Open>()
    for (const name of this.store.names('chats')) {
      if (name.endsWith('.before.json')) {
        const open = this.store.read<Open | null>(`chats/${name}`, null)
        if (!open || old(`chats/${name}`, KEEP_MS)) this.store.drop(`chats/${name}`)
        else opens.set(name, open)
      } else if (name.endsWith('.json')) {
        const all = this.store.read<Rec[]>(`chats/${name}`, [])
        const kept = all.filter((r) => !old(`chats/${name}|${r.id}`, KEEP_MS))
        if (kept.length !== all.length) this.thin(name, all, all.filter((r) => !kept.includes(r)), 'age')
        if (kept.length !== all.length) kept.length ? this.store.write(`chats/${name}`, kept) : this.store.drop(`chats/${name}`)
        if (kept.length) chats.set(name, kept)
      } else this.store.drop(`chats/${name}`)
    }
    // A folder no chat has anything of is not kept: the chat it was read for was deleted, or works elsewhere now.
    const named = new Set([...[...opens.values()].map((o) => o.root), ...[...chats.values()].flat().map((r) => r.root)].map(folderName))
    const folders = new Map<string, { at: number; files: Record<string, { id: string }> }>()
    for (const name of this.store.names('folders')) {
      const cache = this.store.read<{ at: number; files: Record<string, { id: string }> } | null>(`folders/${name}`, null)
      if (!cache || old(`folders/${name}`, KEEP_MS) || !named.has(`folders/${name}`)) this.store.drop(`folders/${name}`)
      else folders.set(`folders/${name}`, cache)
    }
    // How many things name each copy, and what all of them take.
    const sizes = this.store.sizes()
    const uses = new Map<string, number>()
    let total = 0
    const add = (ids: Iterable<string>): void => { for (const id of ids) { const n = uses.get(id) || 0; if (!n) total += sizes.get(id) || 0; uses.set(id, n + 1) } }
    const drop = (ids: Iterable<string>): void => { for (const id of ids) { const n = (uses.get(id) || 1) - 1; if (n) uses.set(id, n); else { uses.delete(id); total -= sizes.get(id) || 0 } } }
    for (const recs of chats.values()) for (const r of recs) add(idsOfRec(r))
    for (const o of opens.values()) add([...idsOfFiles(o.picture?.files), ...idsOfMarks(o.marks)])
    for (const c of folders.values()) add(idsOfFiles(c.files))
    add(idsOfSteps(this.waiting()))
    const cap = this.opts.cap ?? CAP_BYTES
    // Too much: first whole folders, the one longest unused first, with the pictures of requests that are over. They can be read again.
    for (const [name, cache] of [...folders].sort((a, b) => a[1].at - b[1].at)) {
      if (total <= cap) break
      const its = [...opens].filter(([, o]) => folderName(o.root) === name)
      if (its.some(([, o]) => !o.closed)) continue
      for (const [n, o] of its) {
        opens.delete(n)
        this.store.drop(`chats/${n}`)
        drop([...idsOfFiles(o.picture?.files), ...idsOfMarks(o.marks)])
      }
      this.store.drop(name)
      drop(idsOfFiles(cache.files))
    }
    // Then requests, the one longest left alone first. None within its days, however much it is: what was gone back from
    // is nowhere else.
    for (const { name, r } of [...chats].flatMap(([name, recs]) => recs.map((r) => ({ name, r }))).sort((a, b) => lastUse(a.r) - lastUse(b.r))) {
      if (total <= cap) break
      if (!old(`chats/${name}|${r.id}`, LEAST_MS)) continue
      this.thin(name, chats.get(name)!, [r], 'room')
      const rest = chats.get(name)!.filter((x) => x !== r)
      chats.set(name, rest)
      rest.length ? this.store.write(`chats/${name}`, rest) : this.store.drop(`chats/${name}`)
      drop(idsOfRec(r))
    }
    this.store.remove([...sizes.keys()].filter((id) => !uses.has(id)))
  }
}
